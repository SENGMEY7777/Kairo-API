const fs = require('fs/promises');
const path = require('path');
const axios = require('axios');
const { GoogleGenAI } = require('@google/genai');

const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;
const IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-image';
const ALLOW_WATERMARKED_FALLBACK = String(process.env.ALLOW_WATERMARKED_IMAGE_FALLBACK || '')
    .trim()
    .toLowerCase() === 'true';

const getImageDimensions = (aspectRatio) => ({
    width: aspectRatio === '16:9' ? 1280 : aspectRatio === '9:16' ? 720 : 1024,
    height: aspectRatio === '16:9' ? 720
        : aspectRatio === '9:16' ? 1280
            : aspectRatio === '4:3' ? 768
                : aspectRatio === '3:4' ? 1365
                    : 1024,
});

const getImageSizeCandidates = (requestedSize) => {
    const size = String(requestedSize || '').trim().toUpperCase();

    if (size === '1K') return ['1K'];
    if (size === '2K') return ['2K', '1K'];
    if (size === '4K') return ['4K', '2K', '1K'];

    return ['2K', '1K'];
};

const buildImageGenerationPrompt = (prompt, assetType = '') => {
    const userPrompt = String(prompt || '').trim();

    if (assetType === 'logo' || /\b(?:logo|brand\s+mark|wordmark|logomark|favicon)\b/i.test(userPrompt)) {
        return `${userPrompt}\n\nCreate a clean, production-ready brand asset with crisp edges, balanced composition, and accurate typography. Do not use a watermark, provider logo, mockup, attribution, or unrelated text.`;
    }

    if (/\b(?:illustration|cartoon|anime|vector|3d|render|icon|artwork)\b/i.test(userPrompt)) {
        return `${userPrompt}\n\nRender at high quality with crisp detail, clean edges, coherent lighting, accurate proportions, and no watermark, provider logo, mockup, or unrelated text.`;
    }

    return `${userPrompt}\n\nGenerate a high-quality photorealistic real-life image. Use a natural camera look, realistic materials and skin, accurate anatomy and proportions, sharp fine detail, natural lighting, believable shadows, and professional depth of field. Do not use cartoon, anime, illustration, plastic skin, 3D render, blurry faces, distorted hands, duplicate people, watermark, provider logo, mockup, or unrelated text.`;
};

const extractUserBrief = (prompt) => {
    const text = String(prompt || '').replace(/\s+/g, ' ').trim();
    const quotedBrief = text.match(/user brief:\s*["“](.*?)["”]/i)?.[1];

    return (quotedBrief || text).trim();
};

const getKnownLogoBrand = (prompt, assetType = '') => {
    const text = extractUserBrief(prompt).toLowerCase();
    const isLogoRequest = assetType === 'logo'
        || /\b(?:logo|brand\s+mark|wordmark|logomark|favicon)\b/.test(text);

    if (!isLogoRequest) return null;

    if (/\bnode(?:\.js|js|\s+js)\b/.test(text)) return 'nodejs';
    if (/\bphp\b/.test(text)) return 'php';

    return null;
};

const OFFICIAL_LOGO_ASSETS = {
    nodejs: {
        url: 'https://nodejs.org/static/logos/nodejsDark.svg',
        engine: 'Official Node.js brand asset',
    },
    php: {
        url: 'https://www.php.net/images/logos/new-php-logo.svg',
        engine: 'Official PHP brand asset',
    },
};

const getLogoColors = (prompt) => {
    const text = extractUserBrief(prompt).toLowerCase();
    const knownBrand = getKnownLogoBrand(prompt);

    if (knownBrand === 'nodejs') {
        return {primary: '#339933', secondary: '#111111'};
    }

    if (/\b(?:green|eco|organic|sustainable)\b/.test(text)) {
        return {primary: '#15803d', secondary: '#14532d'};
    }

    if (/\b(?:purple|violet)\b/.test(text)) {
        return {primary: '#7c3aed', secondary: '#4c1d95'};
    }

    if (/\b(?:red|sale|discount)\b/.test(text)) {
        return {primary: '#dc2626', secondary: '#7f1d1d'};
    }

    if (/\b(?:black|luxury|premium)\b/.test(text)) {
        return {primary: '#111827', secondary: '#374151'};
    }

    return {primary: '#2563eb', secondary: '#0f172a'};
};

const getLogoConcept = (prompt) => {
    const text = extractUserBrief(prompt).toLowerCase();
    const knownBrand = getKnownLogoBrand(prompt);

    if (knownBrand) return knownBrand;

    if (/\b(?:student|leadership|education|school|academy|university|learning|campus|mentor|teacher)\b/.test(text)) {
        return 'education';
    }

    if (/\b(?:php|laravel|backend|frontend|web|api|technology|tech|software|ai|robot|cyber|digital|cloud|code|developer)\b/.test(text)) {
        return 'technology';
    }

    if (/\b(?:health|medical|clinic|hospital|wellness|fitness|care)\b/.test(text)) {
        return 'health';
    }

    if (/\b(?:finance|bank|money|payment|investment|accounting|wallet)\b/.test(text)) {
        return 'finance';
    }

    if (/\b(?:travel|tourism|airline|journey|vacation|trip|explore)\b/.test(text)) {
        return 'travel';
    }

    if (/\b(?:food|restaurant|coffee|bakery|cafe|grocery|kitchen)\b/.test(text)) {
        return 'food';
    }

    if (/\b(?:eco|organic|nature|environment|sustainable|green|earth)\b/.test(text)) {
        return 'environment';
    }

    if (/\b(?:ecommerce|e-commerce|shop|shopping|store|retail|market|product|cart)\b/.test(text)) {
        return 'ecommerce';
    }

    return 'abstract';
};

const getLogoLabel = (prompt, concept) => {
    const knownLabels = {
        nodejs: 'NODE.JS',
        php: 'PHP',
        education: 'STUDENT LEADERSHIP',
        technology: 'SMART TECHNOLOGY',
        health: 'HEALTH & CARE',
        finance: 'TRUSTED FINANCE',
        travel: 'OPEN HORIZONS',
        food: 'GOOD TASTE',
        environment: 'BETTER EARTH',
        ecommerce: 'E-COMMERCE',
        abstract: 'YOUR BRAND',
    };
    const brief = extractUserBrief(prompt);
    const text = brief.toLowerCase();
    const customName = brief.match(/\b(?:named|called)\s+["']?([a-z0-9][a-z0-9 &-]{2,28})/i)?.[1]
        ?.replace(/\b(?:logo|icon|mark|design|style)\b.*$/i, '')
        .trim();

    if (customName && customName.length >= 3) {
        return customName.toUpperCase().slice(0, 24);
    }

    const subject = brief
        .match(/\b(?:logo|brand\s+mark|wordmark|logomark|favicon)\b(?:\s+(?:about|for|of))?\s+(.+?)(?:[.!?,;]|$)/i)?.[1]
        ?.replace(/^(?:a|an|the)\s+/i, '')
        .replace(/\b(?:using|with|in|on|style|styled|colors?|colours?|palette)\b[\s\S]*$/i, '')
        .replace(/\b(?:logo|brand\s+mark|wordmark|logomark|favicon)\b$/i, '')
        .trim();

    if (subject && subject.length >= 2) {
        const normalizedSubject = subject.toLowerCase();

        if (/\bnode(?:\.js|js|\s+js)\b/.test(normalizedSubject)) return 'NODE.JS';
        if (/\bphp\b/.test(normalizedSubject)) return 'PHP';
        if (/\be-?commerce\b|\bshop(?:ping)?\b|\bstore\b/.test(normalizedSubject)) return 'E-COMMERCE';

        return subject.toUpperCase().slice(0, 24);
    }

    return knownLabels[concept] || knownLabels.abstract;
};

const escapeXml = (value) => String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const getLogoLabelLayout = (label) => {
    const words = String(label || '').trim().split(/\s+/).filter(Boolean);
    const shouldWrap = String(label || '').length > 15 && words.length > 1;
    const lines = shouldWrap
        ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')]
        : [String(label || '')];
    const fontSize = lines.length > 1 ? 46 : (lines[0].length > 19 ? 42 : 52);
    const firstLineY = lines.length > 1 ? 278 : 318;
    const text = lines.map((line, index) => (
        `<tspan x="610" dy="${index === 0 ? 0 : 60}">${escapeXml(line)}</tspan>`
    )).join('');

    return {fontSize, firstLineY, text};
};

const getLogoMark = (concept, primary, secondary) => {
    switch (concept) {
    case 'nodejs':
        return `<g>
  <path d="M300 66 500 181v238L300 534 100 419V181L300 66Z" fill="${primary}"/>
  <path d="M300 112 460 204v192L300 488 140 396V204L300 112Z" fill="#fff" opacity=".12"/>
  <text x="300" y="375" text-anchor="middle" fill="#fff" font-family="Arial, Helvetica, sans-serif" font-size="132" font-weight="700" letter-spacing="-8">JS</text>
</g>`;
    case 'php':
        return `<g>
  <ellipse cx="300" cy="300" rx="224" ry="142" fill="#8892bf" stroke="#4f5b93" stroke-width="14"/>
  <text x="300" y="350" text-anchor="middle" fill="#fff" font-family="Arial, Helvetica, sans-serif" font-size="144" font-style="italic" font-weight="700" letter-spacing="-12">php</text>
</g>`;
    case 'education':
        return `<g>
  <circle cx="300" cy="300" r="222" fill="${primary}"/>
  <path d="M108 270 300 164l192 106-192 106-192-106Z" fill="#fff"/>
  <path d="M174 314v76c74 58 178 58 252 0v-76" fill="none" stroke="#fff" stroke-width="24" stroke-linejoin="round"/>
  <path d="M492 270v142" fill="none" stroke="#fff" stroke-width="20" stroke-linecap="round"/>
  <circle cx="492" cy="430" r="24" fill="${secondary}"/>
  <path d="M300 166v68" fill="none" stroke="${secondary}" stroke-width="18" stroke-linecap="round"/>
</g>`;
    case 'technology':
        return `<g>
  <rect x="90" y="90" width="420" height="420" rx="112" fill="${secondary}"/>
  <path d="M176 300h82l38-92 52 184 38-92h74" fill="none" stroke="${primary}" stroke-width="30" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M300 90v-46M90 300H44M510 300h46M300 510v46" stroke="${primary}" stroke-width="18" stroke-linecap="round"/>
</g>`;
    case 'health':
        return `<g>
  <circle cx="300" cy="300" r="220" fill="#fff" stroke="${primary}" stroke-width="34"/>
  <path d="M300 166v268M166 300h268" stroke="${secondary}" stroke-width="58" stroke-linecap="round"/>
  <path d="M190 390c34 72 186 72 220 0" fill="none" stroke="${primary}" stroke-width="22" stroke-linecap="round"/>
</g>`;
    case 'finance':
        return `<g>
  <circle cx="300" cy="300" r="220" fill="${secondary}"/>
  <path d="M176 390v-70M260 390V236M344 390v-112M428 390V178" stroke="${primary}" stroke-width="48" stroke-linecap="round"/>
  <path d="m164 230 80-58 80 34 96-82" fill="none" stroke="#fff" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>
</g>`;
    case 'travel':
        return `<g>
  <circle cx="300" cy="300" r="220" fill="${primary}"/>
  <circle cx="300" cy="300" r="130" fill="none" stroke="#fff" stroke-width="22"/>
  <path d="m300 154 42 146-42 146-42-146 42-146Z" fill="${secondary}"/>
  <path d="m154 300 146-42 146 42-146 42-146-42Z" fill="#fff" opacity=".92"/>
</g>`;
    case 'food':
        return `<g>
  <path d="M104 330h392" stroke="${secondary}" stroke-width="34" stroke-linecap="round"/>
  <path d="M148 330c0-102 76-180 152-180s152 78 152 180" fill="${primary}"/>
  <path d="M204 392h192M236 452h128" stroke="${secondary}" stroke-width="28" stroke-linecap="round"/>
</g>`;
    case 'environment':
        return `<g>
  <path d="M300 502c-138-46-204-160-142-332 170-12 286 54 298 190 8 96-48 140-156 142Z" fill="${primary}"/>
  <path d="M160 490c86-86 156-160 264-258" fill="none" stroke="#fff" stroke-width="24" stroke-linecap="round"/>
  <path d="M300 502c-12-86-2-150 34-204" fill="none" stroke="${secondary}" stroke-width="18" stroke-linecap="round"/>
</g>`;
    case 'ecommerce':
        return `<g>
  <path d="M108 238h384l-34 278H142l-34-278Z" fill="${primary}"/>
  <path d="M206 238v-42c0-52 42-94 94-94s94 42 94 94v42" fill="none" stroke="${secondary}" stroke-width="34" stroke-linecap="round"/>
  <path d="m208 376 64 64 132-152" fill="none" stroke="#fff" stroke-width="36" stroke-linecap="round" stroke-linejoin="round"/>
</g>`;
    default:
        return `<g>
  <rect x="82" y="82" width="436" height="436" rx="128" fill="${secondary}"/>
  <path d="M166 356 300 160l134 196-134 90-134-90Z" fill="${primary}"/>
  <circle cx="300" cy="300" r="52" fill="#fff"/>
</g>`;
    }
};

const createLogoSvg = (prompt) => {
    const {primary, secondary} = getLogoColors(prompt);
    const concept = getLogoConcept(prompt);
    const label = getLogoLabel(prompt, concept);
    const labelLayout = getLogoLabelLayout(label);

    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="700" viewBox="0 0 1200 700" role="img" aria-labelledby="title description">
  <title id="title">${escapeXml(label)} logo</title>
  <desc id="description">A clean ${escapeXml(concept)} logo generated from the user prompt</desc>
  <rect width="1200" height="700" rx="48" fill="#ffffff"/>
  ${getLogoMark(concept, primary, secondary)}
  <text x="610" y="${labelLayout.firstLineY}" fill="${secondary}" font-family="Arial, Helvetica, sans-serif" font-size="${labelLayout.fontSize}" font-weight="700" letter-spacing="3" textLength="520" lengthAdjust="spacingAndGlyphs">${labelLayout.text}</text>
</svg>
`;
};

const createRemoteImageUrl = (prompt, aspectRatio) => {
    const {width, height} = getImageDimensions(aspectRatio);
    const encodedPrompt = encodeURIComponent(prompt);

    return `https://image.pollinations.ai/prompt/${encodedPrompt}?width=${width}&height=${height}&nologo=true&enhance=true`;
};

const writeOfficialLogoAsset = async ({brand, workspacePath, fileName, outputMode}) => {
    const asset = OFFICIAL_LOGO_ASSETS[brand];
    if (!asset) return null;

    if (outputMode === 'url') {
        return {
            success: true,
            outputMode,
            fileName,
            engine: asset.engine,
            imageUrl: asset.url,
            remoteImageUrl: asset.url,
        };
    }

    const officialFileName = /\.svg$/i.test(fileName)
        ? fileName
        : fileName.replace(/\.(?:png|jpe?g)$/i, '.svg');
    const officialFilePath = path.resolve(workspacePath, officialFileName);
    const response = await axios.get(asset.url, {
        responseType: 'text',
        timeout: 15000,
        headers: {Accept: 'image/svg+xml'},
    });
    const svg = String(response.data || '');

    if (!/<svg[\s>]/i.test(svg)) {
        throw new Error(`Official ${brand} logo response was not a valid SVG`);
    }

    await fs.writeFile(officialFilePath, svg, 'utf8');

    return {
        success: true,
        fileName: officialFileName,
        filePath: officialFilePath,
        engine: asset.engine,
        imageUrl: `/workspaces/${path.basename(workspacePath)}/${officialFileName}`,
        ...(outputMode === 'both' ? {remoteImageUrl: asset.url} : {}),
    };
};

/**
 * Tool: imageGenerator
 * Generates an image using the Google Gemini image model with a controlled fallback.
 * @param {object} input
 * @param {string} input.prompt - Description of the image to generate
 * @param {string} [input.fileName] - Output image filename (e.g. 'hero_banner.png')
 * @param {string} [input.aspectRatio] - '1:1', '16:9', '9:16', '4:3', '3:4'
 * @param {string} [input.outputMode] - 'file' (default), 'url', or 'both'
 * @param {boolean} [input.watermarkFree] - Require a provider asset without a provider watermark
 * @param {string} workspacePath - Output workspace folder
 */
async function imageGenerator(input, workspacePath) {
    const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
    if (!prompt) {
        throw new Error('A prompt describing the image to generate is required');
    }

    const rawFileName = typeof input.fileName === 'string' && input.fileName.trim()
        ? input.fileName.trim()
        : `image_${Date.now()}.png`;

    const fileName = /\.(?:png|jpe?g|svg)$/i.test(rawFileName)
        ? rawFileName
        : `${rawFileName}.png`;
    const isLogoAsset = input.assetType === 'logo'
        || /\b(?:logo|logos|brand\s+mark|wordmark|logomark|favicon)\b/i.test(prompt);

    if (
        path.basename(fileName) !== fileName
        || fileName.split(/[\\/]/).includes('..')
        || fileName.startsWith('.')
    ) {
        throw new Error('Image fileName must be a simple relative image filename');
    }

    const outputPath = path.resolve(workspacePath, fileName);
    const validAspectRatios = ['1:1', '16:9', '9:16', '4:3', '3:4'];
    const aspectRatio = validAspectRatios.includes(input.aspectRatio) ? input.aspectRatio : '1:1';
    const outputMode = String(input.outputMode || 'file').trim().toLowerCase();

    if (!['file', 'url', 'both'].includes(outputMode)) {
        throw new Error("imageGenerator outputMode must be 'file', 'url', or 'both'");
    }

    const remoteUrlRequest = outputMode === 'url'
        && input.watermarkFree !== true
        && !isLogoAsset;
    const explicitlyAllowsWatermarkedFallback = input.watermarkFree === false
        || input.allowWatermarkedFallback === true;
    const watermarkFree = !remoteUrlRequest && !explicitlyAllowsWatermarkedFallback;
    const generationPrompt = buildImageGenerationPrompt(prompt, input.assetType);
    const imageSizeCandidates = getImageSizeCandidates(
        input.imageSize || process.env.GEMINI_IMAGE_SIZE,
    );

    const remoteImageUrl = createRemoteImageUrl(generationPrompt, aspectRatio);
    const knownBrand = getKnownLogoBrand(prompt, input.assetType);

    if (knownBrand && OFFICIAL_LOGO_ASSETS[knownBrand]) {
        try {
            const officialLogo = await writeOfficialLogoAsset({
                brand: knownBrand,
                workspacePath,
                fileName,
                outputMode,
            });

            if (officialLogo) {
                return {
                    prompt,
                    aspectRatio,
                    ...officialLogo,
                };
            }
        } catch (officialLogoError) {
            console.warn('⚠️ [Official logo] Asset unavailable, using the remaining image providers:', officialLogoError.message || officialLogoError);
        }
    }

    // URL-only requests intentionally use the remote provider so generated
    // HTML can load the asset directly. File and both modes require a clean
    // local asset unless the caller explicitly allows a watermarked fallback.
    if (remoteUrlRequest) {
        return {
            success: true,
            prompt,
            aspectRatio,
            outputMode,
            engine: 'Pollinations remote image URL',
            imageUrl: remoteImageUrl,
            remoteImageUrl,
        };
    }

    // 1. Try the Gemini image model through generateContent. The older
    // generateImages/Imagen path requires Vertex AI and is not supported by
    // regular Gemini API keys.
    if (ai && ai.models && typeof ai.models.generateContent === 'function') {
        for (const imageSize of imageSizeCandidates) {
            try {
                const response = await ai.models.generateContent({
                    model: IMAGE_MODEL,
                    contents: generationPrompt,
                    config: {
                        responseModalities: ['IMAGE'],
                        imageConfig: {
                            aspectRatio,
                            imageSize,
                        },
                    },
                });

                const imageBase64 = response?.candidates
                    ?.flatMap((candidate) => candidate?.content?.parts || [])
                    .find((part) => part?.inlineData?.data)
                    ?.inlineData?.data;

                if (imageBase64) {
                    await fs.writeFile(outputPath, Buffer.from(imageBase64, 'base64'));
                    return {
                        success: true,
                        prompt,
                        fileName,
                        filePath: outputPath,
                        engine: `Gemini image model (${IMAGE_MODEL}, ${imageSize})`,
                        imageUrl: `/workspaces/${path.basename(workspacePath)}/${fileName}`,
                        ...(outputMode === 'both' ? {remoteImageUrl} : {}),
                    };
                }

                throw new Error(`Gemini image model '${IMAGE_MODEL}' returned no image data`);
            } catch (imagenError) {
                console.warn(`⚠️ [Gemini image] ${imageSize} attempt error, trying the next size:`, imagenError.message || imagenError);
            }
        }
    }

    // A logo is still useful when the configured image model is temporarily
    // unavailable or its quota is exhausted. Return a clean, deterministic
    // vector fallback instead of a portrait or a watermarked provider image.
    if (isLogoAsset) {
        const logoFileName = fileName.replace(/\.(?:png|jpe?g)$/i, '.svg');
        const logoFilePath = path.resolve(workspacePath, logoFileName);
        await fs.writeFile(logoFilePath, createLogoSvg(prompt), 'utf8');

        return {
            success: true,
            prompt,
            fileName: logoFileName,
            filePath: logoFilePath,
            engine: 'KAIRO clean SVG logo fallback',
            imageUrl: `/workspaces/${path.basename(workspacePath)}/${logoFileName}`,
        };
    }

    // A remote fallback may carry provider branding. Never use it for direct
    // chat assets that explicitly requested a clean, watermark-free result.
    if (watermarkFree && !ALLOW_WATERMARKED_FALLBACK) {
        throw new Error(
            `Watermark-free image generation failed because Gemini image model '${IMAGE_MODEL}' was unavailable. `
            + 'Configure a working GEMINI_API_KEY/GEMINI_IMAGE_MODEL instead of using a watermarked fallback.',
        );
    }

    // 2. High-Quality Free AI Image Engine Fallback. This path is retained for
    // workflow HTML that intentionally uses remote images, but is opt-in for
    // watermark-free requests via ALLOW_WATERMARKED_IMAGE_FALLBACK=true.
    try {
        const fallbackUrl = remoteImageUrl;

        const imageRes = await axios.get(fallbackUrl, {
            responseType: 'arraybuffer',
            timeout: 30000,
        });

        await fs.writeFile(outputPath, Buffer.from(imageRes.data));

        return {
            success: true,
            prompt,
            fileName,
            filePath: outputPath,
            engine: 'AI Image Engine (Pollinations)',
            imageUrl: `/workspaces/${path.basename(workspacePath)}/${fileName}`,
            ...(outputMode === 'both' ? {remoteImageUrl} : {}),
        };
    } catch (fallbackError) {
        throw new Error(`Failed to generate image: ${fallbackError.message}`);
    }
}

module.exports = {
    imageGenerator,
    createLogoSvg,
    getKnownLogoBrand,
    buildImageGenerationPrompt,
};
