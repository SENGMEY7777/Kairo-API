const test = require('node:test');
const assert = require('node:assert/strict');

const {buildImageGenerationPrompt, createLogoSvg, getKnownLogoBrand} = require('../tools/imageGenerator');

test('adds high-quality real-life constraints to ordinary image prompts', () => {
    const prompt = buildImageGenerationPrompt('Generate a photo of a founder in a boardroom', 'image');

    assert.match(prompt, /photorealistic real-life image/i);
    assert.match(prompt, /accurate anatomy and proportions/i);
    assert.match(prompt, /watermark/i);
});

test('recognizes Node.js as a known logo brand', () => {
    assert.equal(getKnownLogoBrand('Create the real Node.js logo'), 'nodejs');
    assert.equal(getKnownLogoBrand('Create the real PHP logo'), 'php');
    assert.equal(getKnownLogoBrand('Create a logo for a custom JavaScript app'), null);
    assert.equal(getKnownLogoBrand('Generate an image of PHP code'), null);
});

test('logo fallback uses the quoted user brief instead of internal constraints', () => {
    const prompt = 'Create a professional logo based exactly on this user brief: "give me generate logo php". Do not assume ecommerce or use shopping bags unless requested.';
    const svg = createLogoSvg(prompt);

    assert.match(svg, /<tspan[^>]*>PHP<\/tspan>/);
    assert.doesNotMatch(svg, /E-COMMERCE/);
    assert.doesNotMatch(svg, /PROMPT-ALIGNED BRAND MARK/);
    assert.doesNotMatch(svg, /<path d="M610/);
    assert.match(svg, /A clean php logo generated from the user prompt/);
    assert.match(svg, /<ellipse cx="300" cy="300"/);
});
