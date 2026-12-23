const crypto = require('crypto');
const fs = require('fs/promises');
const fsSync = require('fs');
const os = require('os');
const path = require('path');

const {generateStructureClient, skGemini} = require('../../configs/llm');
const {
    bulkInsertTaskNodes,
    updateExecutionRunStatus,
} = require('../../models/workflow/workflowModel');
const {dagPlanSchema} = require('../../validators/workflow/workflowValidator');
const {emitWorkflowEvent} = require('../telemetry');
const {createPlanNormalizer} = require('./planNormalizer');
const {createPlanValidator} = require('./planValidator');
const {createPlannerRules} = require('./normalizationRules');
const plannerConstants = require('./constants');
const {
    TOOL_MAP,
    LOCAL_DESKTOP_OUTPUT_ENABLED,
    DIRECTORY_ACTIONS,
    DESKTOP_FILE_ACTION,
    DESKTOP_FILES_ACTION,
    FILE_WRITE_ACTIONS,
    IMAGE_GENERATOR_TOOL,
    REMOTE_IMAGE_SEARCH_TOOL,
    PRODUCT_COUNT_WORDS,
    IMAGE_INTENT_PATTERN,
    IMAGE_KEYWORD_PATTERN,
    IMAGE_URL_INTENT_PATTERN,
    INTERNET_IMAGE_INTENT_PATTERN,
    DESKTOP_ASSET_INTENT_PATTERN,
    LOCAL_DESTINATION_PATH_PATTERN,
    DESKTOP_PATH_PATTERN,
} = plannerConstants;
const {generateDynamicProductionCode} = require('./productionCodeTemplates');
const plannerRules = createPlannerRules({
    constants: plannerConstants,
    generateDynamicProductionCode,
    normalizePlan: (...args) => normalizePlan(...args),
    normalizeLocalDestination: (...args) => normalizeLocalDestination(...args),
});

const {
    INVALID_REMOVAL_TARGETS,
    appendDesktopExportTask,
    appendDownloadsExportTask,
    buildDeterministicRemovalPlan,
    canonicalizeProjectPath,
    cleanDesktopRelativePath,
    cleanImageFileName,
    cleanRelativeDirectoryPath,
    cleanRelativeFilePath,
    containsDynamicImagePlaceholder,
    createHomepageImagePrompt,
    deduplicateProjectDirectoryTasks,
    detectProjectGitState,
    ensureDesktopIndexTask,
    ensureDesktopPromptFileTasks,
    ensureExplicitProjectTreeDirectories,
    ensureHomepageContent,
    ensureHomepageImageTasks,
    ensureNodeDesktopProjectTasks,
    ensurePiniaDesktopProjectTasks,
    ensureRequestedArchitectureDirectories,
    ensureRequestedHtmlTask,
    ensureVueBuildToolingTasks,
    ensureVueDesktopProjectTasks,
    ensureVueEntryPointTask,
    escapeHtmlAttribute,
    extractDesktopFileNames,
    extractDynamicImageDependencyKeys,
    extractDynamicTargetBranch,
    extractHomepageTopic,
    extractProductCount,
    extractProjectTreeLayout,
    extractRemovalTarget,
    extractRenamePaths,
    extractRequestedHtmlFileName,
    formatStandardGitPushCommand,
    generateDynamicCommitMessage,
    getHtmlContentFromTask,
    getProjectFileEntries,
    getUniqueNodeKey,
    getUserGoalText,
    hasGeneratedFileContent,
    hasLocalExportTask,
    inferDesktopAssetPath,
    inferDirectoryPath,
    inferExistingDesktopProjectPath,
    inferImageFileName,
    inferNodeProjectSourceDirectory,
    inferProjectSourceDirectories,
    injectHomepageImagePlaceholder,
    isDesktopAssetTask,
    isDesktopDirectoryTask,
    isDesktopExportRequest,
    isDesktopOutputRequest,
    isDirectoryCreationTask,
    isDownloadsOutputRequest,
    isDynamicHomepageImageRequest,
    isExplicitBuildRequest,
    isExplicitDesktopWriteRequest,
    isExplicitExistingProjectUpdateRequest,
    isExplicitLintRequest,
    isHtmlSourceRequest,
    isIdempotentDesktopSetupRequest,
    isImageGenerationTask,
    isIndexHtmlRequest,
    isIndexHtmlTask,
    isLintCommandTask,
    isLogoRequest,
    isNodeProjectSetupRequest,
    isPhpProjectSetupRequest,
    isOutputProducingTask,
    isPiniaInstallTask,
    isPiniaMainTask,
    isPiniaProjectSetupRequest,
    isPiniaStoreTask,
    isProjectPreparationRequest,
    isRemovalRequest,
    isRenameRequest,
    isRuntimeCrashOrErrorReport,
    isStructureCleanupRequest,
    isUnrequestedVerificationTask,
    isViteConfigTask,
    isVueBuildPlan,
    isVueBuildRequest,
    isVueInstallTask,
    isVueProjectSetupRequest,
    isVueScaffoldTask,
    normalizeChainedCommandTasks,
    normalizeDesktopAssetTasks,
    normalizeDesktopFileTasks,
    normalizeDirectoryTask,
    normalizeDynamicNodeDesktopTasks,
    normalizeExistingProjectUpdateTasks,
    normalizeGitBranchTasks,
    normalizeGitCommitTasks,
    normalizeGitPushWorkflowTasks,
    normalizeHomepageImageReferences,
    normalizeIdempotentDesktopSetupTasks,
    normalizeImageTasks,
    normalizeLocalExportTasks,
    normalizeNodeProjectDirectoryPath,
    normalizeNodeProjectFilePath,
    normalizeNonImageTask,
    normalizePackageJsonScriptTasks,
    normalizeProjectPreparationTasks,
    normalizePromptVerificationTasks,
    normalizeRemovalPlan,
    normalizeRenamePlan,
    normalizeServerReviewAndFixTasks,
    normalizeStructureCleanupTasks,
    shouldExportWorkspaceToDesktop,
    splitSequentialCommand,
    synchronizeDynamicImageDependencies,
    wantsRemoteImageUrls,
} = plannerRules;

const plannerNormalizers = plannerRules;

const normalizePlan = createPlanNormalizer({
    TOOL_MAP,
    normalizeDirectoryTask,
    normalizers: plannerNormalizers,
}).normalizePlan;

const getMissingProjectTreeFiles = (plan, goalPrompt) => {
    if (isRuntimeCrashOrErrorReport(goalPrompt)) {
        return [];
    }
    const layout = extractProjectTreeLayout(goalPrompt);
    if (!layout.files.length) {
        return [];
    }

    const projectRoot = cleanRelativeDirectoryPath(
        inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt),
    ) || layout.directories[0]?.split('/')[0]
      || 'project';

    if (!projectRoot) {
        return [];
    }

    const generatedFiles = new Map();
    for (const task of Array.isArray(plan?.tasks) ? plan.tasks : []) {
        for (const entry of getProjectFileEntries(task)) {
            const canonicalPath = canonicalizeProjectPath(entry.path, projectRoot);
            if (canonicalPath) {
                const key = canonicalPath.toLowerCase();
                generatedFiles.set(
                    key,
                    Boolean(generatedFiles.get(key) || hasGeneratedFileContent(entry.content)),
                );
            }
        }
    }

    return layout.files
        .map((relativePath) => canonicalizeProjectPath(relativePath, projectRoot))
        .filter(Boolean)
        .filter((filePath) => !generatedFiles.get(filePath.toLowerCase()));
};

const resolveCompletionFilePath = (value, requestedPaths, projectRoot) => {
    const rawValue = typeof value === 'string'
        ? value.trim().replace(/^['"`]|['"`]$/g, '').replace(/\\/g, '/')
        : '';
    const cleanRoot = cleanRelativeDirectoryPath(projectRoot);
    if (!rawValue || !cleanRoot) {
        return null;
    }

    const rootSegments = cleanRoot.split('/').filter(Boolean);
    const rawSegments = rawValue.split('/').filter(Boolean);
    const desktopIndex = rawSegments.findIndex((segment) => segment.toLowerCase() === 'desktop');
    let canonicalPath = null;

    // Models sometimes echo the user's absolute Desktop path. Accept it only
    // when it contains this exact requested project root, then discard the
    // host-specific prefix before matching against the requested file list.
    if (desktopIndex >= 0) {
        const returnedRoot = rawSegments.slice(desktopIndex + 1, desktopIndex + 1 + rootSegments.length);
        const rootMatches = returnedRoot.length === rootSegments.length
            && rootSegments.every((segment, index) => segment.toLowerCase() === returnedRoot[index].toLowerCase());
        if (!rootMatches) {
            return null;
        }

        const suffix = rawSegments.slice(desktopIndex + 1 + rootSegments.length);
        if (!suffix.length) {
            return null;
        }
        canonicalPath = [...rootSegments, ...suffix].join('/');
    } else {
        const rawPath = cleanRelativeFilePath(rawValue);
        if (!rawPath) {
            return null;
        }
        canonicalPath = canonicalizeProjectPath(rawPath, cleanRoot) || rawPath;
    }

    const candidatePath = canonicalPath.toLowerCase();
    const exactMatch = requestedPaths.find((filePath) => filePath.toLowerCase() === candidatePath);
    if (exactMatch) {
        return exactMatch;
    }

    // Some models return only `fileName` (or a path relative to the project
    // root) even when the prompt contains a nested path. Resolve that output
    // only when it maps to one requested file; ambiguous basenames remain
    // rejected so content cannot be written to the wrong file.
    const suffixMatches = requestedPaths.filter((filePath) => {
        const requestedPath = filePath.toLowerCase();
        return requestedPath.endsWith(`/${candidatePath}`)
            || path.basename(requestedPath) === path.basename(candidatePath);
    });

    return suffixMatches.length === 1 ? suffixMatches[0] : null;
};

const normalizeCompletionFileRecord = (record, fallbackPath = null) => {
    if (typeof record === 'string') {
        return typeof fallbackPath === 'string' && record.trim()
            ? {path: fallbackPath, content: record}
            : null;
    }
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
        return null;
    }

    const filePath = record.path
        || record.filePath
        || record.fileName
        || record.filename
        || record.name
        || fallbackPath;
    const content = record.content
        ?? record.contents
        ?? record.fileContent
        ?? record.code
        ?? record.source
        ?? record.body;

    return typeof filePath === 'string' && typeof content === 'string' && content.trim()
        ? {path: filePath, content}
        : null;
};

const getCompletionFileEntries = (data, requestedBatch) => {
    const fallbackPath = requestedBatch.length === 1 ? requestedBatch[0] : null;
    const entries = [];
    const addCollection = (collection) => {
        if (Array.isArray(collection)) {
            for (const record of collection) {
                const entry = normalizeCompletionFileRecord(record, fallbackPath);
                if (entry) entries.push(entry);
            }
            return;
        }

        if (collection && typeof collection === 'object') {
            for (const [filePath, record] of Object.entries(collection)) {
                const entry = normalizeCompletionFileRecord(record, filePath || fallbackPath);
                if (entry) entries.push(entry);
            }
        }
    };

    if (Array.isArray(data)) {
        addCollection(data);
    } else if (data && typeof data === 'object') {
        for (const key of ['files', 'generatedFiles', 'fileContents', 'outputs']) {
            if (data[key] !== undefined) {
                addCollection(data[key]);
            }
        }

        for (const task of Array.isArray(data.tasks) ? data.tasks : []) {
            const input = task?.toolInput || task?.input || task || {};
            const collections = ['files', 'generatedFiles', 'fileContents']
                .filter((key) => input[key] !== undefined);
            if (collections.length > 0) {
                for (const key of collections) addCollection(input[key]);
            } else {
                const entry = normalizeCompletionFileRecord(input, fallbackPath)
                    || normalizeCompletionFileRecord(task, fallbackPath);
                if (entry) entries.push(entry);
            }
        }
    }

    return entries;
};

const validateRequestedTechnologyStack = (plan, goalPrompt) => {
    if (!isPhpProjectSetupRequest(goalPrompt)) {
        return null;
    }

    const violations = [];
    const nodePathPattern = /(?:^|\/)(?:package\.json|package-lock\.json|app\.js|server\.js|index\.js|routes?\/|controllers?\/|models?\/|services?\/|node_modules(?:\/|$))/i;
    const nodeContentPattern = /require\s*\(\s*['"]express|express\.Router\s*\(|\b(?:npm|node)\s+(?:install|run|start|test|--version|-[ce])\b|\bmodule\.exports\b/i;

    for (const task of Array.isArray(plan?.tasks) ? plan.tasks : []) {
        const input = task?.toolInput || {};
        const entries = Array.isArray(input.files)
            ? input.files
            : input.path || input.fileName
                ? [{path: input.path || input.fileName, content: input.content}]
                : [];

        for (const entry of entries) {
            const filePath = String(entry?.path || entry?.fileName || '').replace(/\\/g, '/');
            const content = String(entry?.content || '');
            const isBrowserAsset = /(?:^|\/)assets\/js\//i.test(filePath);
            if ((!isBrowserAsset && nodePathPattern.test(filePath)) || nodeContentPattern.test(content)) {
                violations.push(filePath || String(task.title || task.nodeKey || 'unnamed task'));
            }
        }

        const command = String(input.command || '');
        if (/\b(?:npm|node)\b/i.test(command)) {
            violations.push(command);
        }
    }

    if (!violations.length) {
        return null;
    }

    return `Technology stack mismatch: the user explicitly requested PHP with PDO/MySQL/XAMPP. Do not generate or execute Node.js/Express artifacts. Remove these violations and create the exact PHP project files instead: ${[...new Set(violations)].slice(0, 8).join(', ')}`;
};

const {validatePlan} = createPlanValidator({
    dagPlanSchema,
    normalizePlan,
    getMissingProjectTreeFiles,
    validateTechnologyStack: validateRequestedTechnologyStack,
});

const completeExplicitProjectTreePlan = async ({
    basePlan,
    goalPrompt,
    runId,
    io,
    generateStructure = generateStructureClient,
    isAborted = null,
}) => {
    const throwIfAborted = () => {
        if (typeof isAborted === 'function' && isAborted()) {
            const error = new Error('Workflow planning was cancelled by the client.');
            error.code = 'WORKFLOW_ABORTED';
            throw error;
        }
    };

    throwIfAborted();
    if (isRuntimeCrashOrErrorReport(goalPrompt)) {
        return normalizePlan(basePlan, {goalPrompt});
    }
    let projectRoot = cleanRelativeDirectoryPath(
        inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt),
    );
    if (!projectRoot) {
        const layout = extractProjectTreeLayout(goalPrompt);
        const treeRoot = layout.directories[0]?.split('/')[0];
        if (treeRoot) projectRoot = treeRoot;
    }
    if (!projectRoot) {
        const destMatch = String(goalPrompt || '').match(/\b(?:folder|directory|project)\s+(?:name(?:'s|\s+is)?|named|called)\s*["'“]([^"'”]+)["'”]/i);
        if (destMatch) projectRoot = cleanRelativeDirectoryPath(destMatch[1]);
    }
    if (!projectRoot) {
        projectRoot = 'E-Commerce-API';
    }

    const completionSystemPrompt = `
You are KAIRO's source-file completion planner.
Generate complete production-quality source/configuration/documentation content for ONLY the exact file paths listed by the user.
Return ONLY valid JSON in this shape: {"files":[{"path":"exact requested path","content":"complete file contents"}]}.
Return exactly one files entry per requested path, with a non-empty content string.
Do not return directory tasks, shell commands, placeholders, TODOs, or files that were not requested.
Preserve the requested runtime, dependencies, security requirements, database behavior, and architecture.
Escape literal backslashes correctly for JSON.
`.trim();

    let workingPlan = normalizePlan(basePlan, {goalPrompt});
    let missingFiles = getMissingProjectTreeFiles(workingPlan, goalPrompt);

    // Complete explicit trees in bounded concurrent batches. The previous
    // implementation bypassed the injected/model completion function and
    // immediately generated generic files, which made recovery tests fail and
    // prevented the planner from using the requested project requirements.
    // Batches keep the request bounded while still allowing large trees to
    // make progress without one model response containing every file.
    if (missingFiles.length > 0 && typeof generateStructure === 'function') {
        const treeFileCount = extractProjectTreeLayout(goalPrompt).files.length;
        const batchSize = 3;
        const maxParallelBatches = 3;
        const maxBatches = Math.min(24, Math.max(6, Math.ceil(treeFileCount / batchSize)));
        const completionTimeoutMs = 60000;
        let nextBatchSize = batchSize;
        let completedBatches = 0;

        while (missingFiles.length > 0 && completedBatches < maxBatches) {
            throwIfAborted();
            const pendingFiles = [...missingFiles];
            const batches = [];
            for (let index = 0; index < maxParallelBatches && index * nextBatchSize < pendingFiles.length; index += 1) {
                batches.push(pendingFiles.slice(index * nextBatchSize, (index + 1) * nextBatchSize));
            }

            if (!batches.length) break;
            completedBatches += batches.length;

            const results = await Promise.allSettled(batches.map(async (requestedBatch) => {
                throwIfAborted();
                const completionPrompt = `
Goal:
${goalPrompt}

Project root: Desktop/${projectRoot}
Generate complete content for exactly these requested files:
${requestedBatch.map((filePath) => `- ${filePath}`).join('\n')}
`.trim();

                return generateStructure({
                    systemPrompt: completionSystemPrompt,
                    userPrompt: completionPrompt,
                    runId,
                    io,
                    maxModelAttempts: 2,
                    maxTransientRetries: 1,
                    timeoutMs: completionTimeoutMs,
                    maxOutputTokens: 8192,
                });
            }));
            throwIfAborted();

            const completedTasks = [];
            for (const [resultIndex, result] of results.entries()) {
                if (result.status !== 'fulfilled') {
                    continue;
                }

                const resultData = result.value?.data ?? result.value;
                const requestedBatch = batches[resultIndex] || [];
                const entries = getCompletionFileEntries(resultData, requestedBatch);
                for (const entry of entries) {
                    const resolvedPath = resolveCompletionFilePath(entry.path, requestedBatch, projectRoot);
                    if (!resolvedPath || !hasGeneratedFileContent(entry.content)) {
                        continue;
                    }

                    completedTasks.push({
                        nodeKey: getUniqueNodeKey([
                            ...(Array.isArray(workingPlan.tasks) ? workingPlan.tasks : []),
                            ...completedTasks,
                        ], `complete_${path.basename(resolvedPath).replace(/[^A-Za-z0-9]+/g, '_').toLowerCase()}`),
                        title: `Create ${resolvedPath}`,
                        instruction: `Create ${resolvedPath} with complete implementation in Desktop/${projectRoot}.`,
                        dependencies: [],
                        assignedTool: 'fileManager',
                        toolInput: {
                            action: 'createDesktopFile',
                            mode: 'create',
                            path: resolvedPath,
                            content: entry.content,
                        },
                    });
                }
            }

            if (completedTasks.length > 0) {
                workingPlan = normalizePlan({
                    ...workingPlan,
                    tasks: [
                        ...(Array.isArray(workingPlan.tasks) ? workingPlan.tasks : []),
                        ...completedTasks,
                    ],
                }, {goalPrompt});
                missingFiles = getMissingProjectTreeFiles(workingPlan, goalPrompt);
                nextBatchSize = batchSize;
            } else if (nextBatchSize > 1) {
                // If a multi-file response is truncated or malformed, retry
                // the same pending files one at a time on the next pass.
                nextBatchSize = 1;
                missingFiles = pendingFiles;
            } else {
                break;
            }
        }
    }

    // Keep a local, deterministic safety net for a provider outage or a
    // model response that omits one or more exact paths. This path is fast and
    // guarantees that every requested task still reaches the scheduler.
    missingFiles = getMissingProjectTreeFiles(workingPlan, goalPrompt);
    if (missingFiles.length > 0) {
        console.log(`📡 [Planner] Filling ${missingFiles.length} remaining tree files with local generation...`);
        const dynamicTasks = [];

        for (const filePath of missingFiles) {
            const content = generateDynamicProductionCode(filePath, goalPrompt, projectRoot);

            dynamicTasks.push({
                nodeKey: getUniqueNodeKey([
                    ...(Array.isArray(workingPlan.tasks) ? workingPlan.tasks : []),
                    ...dynamicTasks,
                ], `complete_${path.basename(filePath).replace(/[^A-Za-z0-9]+/g, '_').toLowerCase()}`),
                title: `Create ${filePath}`,
                instruction: `Create ${filePath} with production-grade implementation in Desktop/${projectRoot}.`,
                dependencies: [],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopFile',
                    mode: 'create',
                    path: filePath,
                    content,
                },
            });
        }

        workingPlan = normalizePlan({
            ...workingPlan,
            tasks: [
                ...(Array.isArray(workingPlan.tasks) ? workingPlan.tasks : []),
                ...dynamicTasks,
            ],
        }, {goalPrompt});
    }

    // Safety guarantee pass: ensure ZERO missing files remain
    let remainingMissing = getMissingProjectTreeFiles(workingPlan, goalPrompt);
    if (remainingMissing.length > 0) {
        console.log(`📡 [Planner Guarantee] Fulfilling ${remainingMissing.length} final missing tree files...`);
        const guaranteeTasks = [];
        for (const filePath of remainingMissing) {
            const canonicalPath = canonicalizeProjectPath(filePath, projectRoot) || filePath;
            const content = generateDynamicProductionCode(canonicalPath, goalPrompt, projectRoot);
            guaranteeTasks.push({
                nodeKey: getUniqueNodeKey([
                    ...(Array.isArray(workingPlan.tasks) ? workingPlan.tasks : []),
                    ...guaranteeTasks,
                ], `complete_${path.basename(canonicalPath).replace(/[^A-Za-z0-9]+/g, '_').toLowerCase()}`),
                title: `Create ${canonicalPath}`,
                instruction: `Create ${canonicalPath} with complete implementation in Desktop/${projectRoot}.`,
                dependencies: [],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopFile',
                    mode: 'create',
                    path: canonicalPath,
                    content,
                },
            });
        }
        workingPlan = normalizePlan({
            ...workingPlan,
            tasks: [
                ...(Array.isArray(workingPlan.tasks) ? workingPlan.tasks : []),
                ...guaranteeTasks,
            ],
        }, {goalPrompt});
    }

    return workingPlan;
};

/**
 * Check for circular dependencies in a DAG using Kahn's algorithm.
 */
const validateAcyclicGraph = (tasks) => {
    const inDegree = new Map();
    const adjacencyList = new Map();

    for (const task of tasks) {
        if (inDegree.has(task.nodeKey)) {
            return false;
        }

        inDegree.set(task.nodeKey, 0);
        adjacencyList.set(task.nodeKey, []);
    }

    for (const task of tasks) {
        for (const dependency of task.dependencies) {
            if (!adjacencyList.has(dependency)) {
                return false;
            }

            adjacencyList.get(dependency).push(task.nodeKey);
            inDegree.set(task.nodeKey, inDegree.get(task.nodeKey) + 1);
        }
    }

    const queue = [];

    for (const [nodeKey, degree] of inDegree) {
        if (degree === 0) {
            queue.push(nodeKey);
        }
    }

    let visitedCount = 0;

    while (queue.length > 0) {
        const currentNode = queue.shift();
        visitedCount++;

        for (const neighbor of adjacencyList.get(currentNode)) {
            const nextDegree = inDegree.get(neighbor) - 1;
            inDegree.set(neighbor, nextDegree);

            if (nextDegree === 0) {
                queue.push(neighbor);
            }
        }
    }

    return visitedCount === tasks.length;
};

const planCache = new Map();
const MAX_CACHE_SIZE = 100;

const getCacheKey = (goalPrompt) => {
    return String(goalPrompt || '').trim().toLowerCase().replace(/\s+/g, ' ');
};

const normalizeLocalDestination = (value) => {
    if (!value) return null;
    let raw = typeof value === 'object'
        ? String(value.workspacePath || value.name || value.path || '').trim()
        : String(value || '').trim();
    raw = raw.replace(/\\/g, '/').replace(/^['"`]|['"`]$/g, '');

    // Strip trailing instruction context if present
    raw = raw
        .split(/\.\s*Create or update/i)[0]
        .split(/\s*\[Follow-up/i)[0]
        .split(/\.\s*Do not choose/i)[0]
        .trim();

    // Strip leading home/tilde or absolute desktop/downloads path
    raw = raw.replace(/^.*?\/(Desktop|Downloads)\//i, '$1/');
    raw = raw.replace(/^~[\\/]+/i, '');
    // Strip trailing line/column numbers (e.g. app.js:38:9) and node_modules subpaths
    raw = raw.replace(/:\d+(?::\d+)?\)*$/g, '');
    raw = raw.replace(/\/node_modules(?:\/.*)?$/i, '');

    const stripTailFile = (rel) => {
        const segs = String(rel || '').split('/').filter(Boolean);
        if (segs.length >= 2 && /\.[A-Za-z0-9]{1,8}$/.test(segs[segs.length - 1])) {
            return segs.slice(0, -1).join('/');
        }
        return rel;
    };

    const match = raw.match(/^(desktop|downloads?)\/(.+)$/i);
    if (match) {
        const location = /^downloads?$/i.test(match[1]) ? 'Downloads' : 'Desktop';
        const relativePath = cleanRelativeDirectoryPath(stripTailFile(match[2].replace(/[.,;!?]+$/, '')));
        if (relativePath) {
            return {location, relativePath};
        }
    }

    // Bare project name or relative path like "smart-parking-system"
    const cleaned = cleanRelativeDirectoryPath(stripTailFile(raw.replace(/^[\\/]+/, '').replace(/[.,;!?]+$/, '')));
    if (cleaned && !['api', 'v1', 'the', 'my', 'a', 'this', 'run'].includes(cleaned.toLowerCase())) {
        return {location: 'Desktop', relativePath: cleaned};
    }

    return null;
};

const findMatchingDesktopProject = async (goalPrompt) => {
    if (!LOCAL_DESKTOP_OUTPUT_ENABLED) return null;
    const text = String(goalPrompt || '').trim();
    if (!text) return null;

    // 1. Extract high-confidence candidates (URLs, repo links, or explicit folder declarations)
    const urlMatches = text.match(/https?:\/\/([a-z0-9_-]+)(?:\.[a-z0-9_-]+)*\.[a-z]{2,}/gi) || [];
    const candidates = [];

    for (const urlStr of urlMatches) {
        try {
            const parsed = new URL(urlStr);
            const hostParts = parsed.hostname.split('.');
            if (hostParts.length >= 2) {
                const deploymentName = hostParts[0];
                candidates.push(deploymentName);
                // Vercel deployment hostnames commonly append a short
                // project suffix, e.g. computer-shop-backend-z5ow. Also
                // compare the stable project slug without that suffix.
                const stableDeploymentName = deploymentName.replace(/-[a-z0-9]{4}$/i, '');
                if (stableDeploymentName !== deploymentName) {
                    candidates.push(stableDeploymentName);
                }
            }
        } catch (_) {}
    }

    const repoMatches = text.match(/(?:github\.com|gitlab\.com)[/:]([a-zA-Z0-9_.-]+)/gi) || [];
    for (const repoStr of repoMatches) {
        const parts = repoStr.split(/[/:/]/);
        const lastPart = parts[parts.length - 1]?.replace(/\.git$/i, '');
        if (lastPart) candidates.push(lastPart);
    }

    const explicitMatches = text.match(/\b(?:project|repo|repository|folder|directory)\s*[:=]\s*["'`]?([a-zA-Z0-9_.-]+)["'`]?/gi) || [];
    for (const m of explicitMatches) {
        const matchPart = m.replace(/^.*[:=]\s*["'`]?/, '').replace(/["'`]$/, '');
        if (matchPart) candidates.push(matchPart);
    }

    // Extract Desktop project folders from terminal errors/stack traces of any length
    // e.g. "/Users/user/Desktop/Mini-Mart/app.js", "~/Desktop/Mini-Mart", "Desktop/Mini-Mart"
    const desktopPathMatches = text.matchAll(/(?:\/Users\/[^\s/'"`]+|~|\b)[\\/]Desktop[\\/]([A-Za-z0-9._-]+)/gi);
    for (const m of desktopPathMatches) {
        if (m[1]) candidates.push(m[1]);
    }

    // Extract macOS zsh/bash prompt directory prefix (e.g. "user@MacBook-Pro Mini-Mart % nodemon app")
    const shellPromptMatches = text.matchAll(/\b[A-Za-z0-9._-]+@[A-Za-z0-9._-]+\s+([A-Za-z0-9][A-Za-z0-9._-]{1,})\s*[%$#]/g);
    for (const m of shellPromptMatches) {
        if (m[1] && m[1] !== '~' && m[1] !== '/') candidates.push(m[1]);
    }

    // Only if prompt is short (e.g. "fix Coffee-Shop-API" or "debug RentRoom-Backend"), extract project-like identifiers
    if (text.length <= 100) {
        const shortMatches = text.match(/\b[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)+\b/g) || [];
        candidates.push(...shortMatches);
    }

    if (candidates.length === 0) {
        return null;
    }

    const normalize = (str) => String(str || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const cleanSuffix = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/(?:self|app|api|backend|frontend|web|live|prod|production|stage|staging|client|server)$/g, '');

    const desktopRoot = path.join(os.homedir(), 'Desktop');

    try {
        const topEntries = await fs.readdir(desktopRoot, {withFileTypes: true});
        const directories = [];

        for (const entry of topEntries) {
            if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
            // Ignore single-letter folders like 's' as valid project candidates
            if (entry.name.length < 2) continue;

            directories.push({relativePath: entry.name, name: entry.name});

            // Also check 1 level deep inside category folders (e.g. Api-Productions, projects, etc.)
            if (['api-productions', 'projects', 'apps', 'code', 'apis', 'services', 'servers'].includes(entry.name.toLowerCase()) || entry.name.includes('-')) {
                try {
                    const subDir = path.join(desktopRoot, entry.name);
                    const subEntries = await fs.readdir(subDir, {withFileTypes: true});
                    for (const sub of subEntries) {
                        if (sub.isDirectory() && !sub.name.startsWith('.') && sub.name.length >= 2) {
                            directories.push({
                                relativePath: `${entry.name}/${sub.name}`,
                                name: sub.name,
                            });
                        }
                    }
                } catch (_) {}
            }
        }

        // Pass 0: Check git remote repos on desktop directories (100% exact match)
        for (const dir of directories) {
            try {
                const gitConfigPath = path.join(desktopRoot, dir.relativePath, '.git', 'config');
                const gitConfig = await fs.readFile(gitConfigPath, 'utf8');
                const match = gitConfig.match(/url\s*=\s*.*\/([^\s\/]+?)(?:\.git)?\s*$/m);
                if (match) {
                    const rawRepoName = match[1].replace(/\.git$/i, '');
                    for (const candidate of candidates) {
                        // Prefer an exact repository/project match before applying
                        // suffix cleanup. `computer-shop` and
                        // `computer-shop-backend` both normalize to `computershop`,
                        // so suffix matching alone can select the wrong folder.
                        const candidateNorm = normalize(candidate);
                        const repoNorm = normalize(rawRepoName);
                        if (candidateNorm && repoNorm && candidateNorm === repoNorm) {
                            return `Desktop/${dir.relativePath}`;
                        }
                    }
                }
            } catch (_) {}
        }

        // Pass 0b: fall back to cleaned remote names only after every exact
        // remote match has been checked.
        for (const dir of directories) {
            try {
                const gitConfigPath = path.join(desktopRoot, dir.relativePath, '.git', 'config');
                const gitConfig = await fs.readFile(gitConfigPath, 'utf8');
                const match = gitConfig.match(/url\s*=\s*.*\/([^\s\/]+?)(?:\.git)?\s*$/m);
                if (match) {
                    const repoName = cleanSuffix(match[1]);
                    for (const candidate of candidates) {
                        const candClean = cleanSuffix(candidate);
                        if (candClean && repoName && (repoName === candClean || (candClean.length >= 4 && repoName.includes(candClean)))) {
                            return `Desktop/${dir.relativePath}`;
                        }
                    }
                }
            } catch (_) {}
        }

        // Pass 1: Cleaned suffix match (e.g. rent-room-self vs RentRoom-Backend -> rentroom === rentroom)
        for (const candidate of candidates) {
            const candClean = cleanSuffix(candidate);
            if (!candClean || candClean.length < 3) continue;

            for (const dir of directories) {
                const dirClean = cleanSuffix(dir.name);
                if (dirClean && candClean && dirClean === candClean) {
                    return `Desktop/${dir.relativePath}`;
                }
            }
        }

        // Pass 2: Exact normalized match
        for (const candidate of candidates) {
            const candNorm = normalize(candidate);
            if (!candNorm || candNorm.length < 3) continue;

            for (const dir of directories) {
                const dirNorm = normalize(dir.name);
                if (dirNorm === candNorm) {
                    return `Desktop/${dir.relativePath}`;
                }
            }
        }

        // Pass 3: High-confidence prefix/suffix match (>= 5 chars each to prevent generic false positives)
        const GENERIC_EXCLUSIONS = new Set(['shop', 'coffee', 'user', 'test', 'demo', 'code', 'data', 'store', 'cart', 'sale', 'node', 'react', 'view', 'apps', 'main', 'core']);
        for (const candidate of candidates) {
            const candClean = cleanSuffix(candidate);
            if (!candClean || candClean.length < 5 || GENERIC_EXCLUSIONS.has(candClean)) continue;

            for (const dir of directories) {
                const dirClean = cleanSuffix(dir.name);
                if (!dirClean || dirClean.length < 5 || GENERIC_EXCLUSIONS.has(dirClean)) continue;

                if (dirClean.startsWith(candClean) || candClean.startsWith(dirClean) || dirClean.endsWith(candClean) || candClean.endsWith(dirClean)) {
                    return `Desktop/${dir.relativePath}`;
                }
            }
        }
    } catch (_) {}

    return null;
};

const buildLocalProjectDiagnosticSnapshot = async (localDestination, goalPrompt, {hasImages = false} = {}) => {
    if (!LOCAL_DESKTOP_OUTPUT_ENABLED) return '';
    const destination = normalizeLocalDestination(localDestination);
    if (!destination || destination.location !== 'Desktop' || !destination.relativePath) {
        return '';
    }

    const text = String(goalPrompt || '');
    const isDebugOrFix = hasImages
        || isRuntimeCrashOrErrorReport(text)
        || /\b(?:fix|bug|error|crash|repair|debug|troubleshoot|broken|cannot\s+find\s+module|module_not_found|eaddrinuse|enoent|typeerror|syntaxerror|referenceerror|exception|stack|failed|analy[sz]e|inspect|review|check|audit|diagnos[ei])\b/i.test(text);
    if (!isDebugOrFix) {
        return '';
    }

    const desktopRoot = path.join(os.homedir(), 'Desktop');
    const projectRoot = path.resolve(desktopRoot, destination.relativePath);
    if (!projectRoot.startsWith(desktopRoot + path.sep)) {
        return '';
    }

    try {
        const rootStats = await fs.stat(projectRoot);
        if (!rootStats.isDirectory()) return '';
    } catch (_) {
        return '';
    }

    const relativeFiles = [];
    const jsFiles = [];
    const walkDir = async (dirPath, depth = 0) => {
        if (depth > 4 || relativeFiles.length >= 80) return;
        let entries = [];
        try {
            entries = await fs.readdir(dirPath, {withFileTypes: true});
        } catch (_) {
            return;
        }
        for (const entry of entries) {
            if (relativeFiles.length >= 80) break;
            if (['node_modules', '.git', 'dist', 'build', '.vercel'].includes(entry.name)) continue;
            const abs = path.join(dirPath, entry.name);
            const rel = path.relative(projectRoot, abs).replace(/\\/g, '/');
            if (entry.isDirectory()) {
                await walkDir(abs, depth + 1);
            } else if (entry.isFile()) {
                relativeFiles.push(rel);
                if (/\.(?:js|cjs|mjs)$/i.test(entry.name)) {
                    jsFiles.push(rel);
                }
            }
        }
    };
    await walkDir(projectRoot, 0);

    const fileMapByBasename = new Map();
    for (const rel of relativeFiles) {
        const base = path.basename(rel).toLowerCase();
        if (!fileMapByBasename.has(base)) fileMapByBasename.set(base, []);
        fileMapByBasename.get(base).push(rel);
    }

    const brokenImports = [];
    const requiredNpmPackages = new Set();
    const NODE_BUILTIN_MODULES = new Set([
        'assert', 'async_hooks', 'buffer', 'child_process', 'cluster', 'console',
        'constants', 'crypto', 'dgram', 'diagnostics_channel', 'dns', 'domain',
        'events', 'fs', 'fs/promises', 'http', 'http2', 'https', 'inspector',
        'module', 'net', 'os', 'path', 'perf_hooks', 'process', 'punycode',
        'querystring', 'readline', 'repl', 'stream', 'stream/promises',
        'stream/web', 'string_decoder', 'timers', 'timers/promises', 'tls',
        'trace_events', 'tty', 'url', 'util', 'util/types', 'v8', 'vm', 'wasi',
        'worker_threads', 'zlib',
    ]);

    for (const relJs of jsFiles.slice(0, 45)) {
        try {
            const content = await fs.readFile(path.join(projectRoot, relJs), 'utf8');
            const lines = content.split(/\r?\n/);
            lines.forEach((line, idx) => {
                // Check relative imports
                const reqMatches = line.matchAll(/require\(\s*['"](\.[^'"]+)['"]\s*\)/g);
                for (const m of reqMatches) {
                    const spec = m[1];
                    const resolvedBase = path.resolve(projectRoot, path.dirname(relJs), spec);
                    const candidates = [
                        resolvedBase,
                        `${resolvedBase}.js`,
                        `${resolvedBase}.cjs`,
                        `${resolvedBase}.json`,
                        path.join(resolvedBase, 'index.js'),
                    ];
                    const exists = candidates.some((c) => {
                        try {
                            return fsSync.existsSync(c);
                        } catch (_) {
                            return false;
                        }
                    });
                    if (!exists) {
                        const targetBase = `${path.basename(spec.replace(/\.(?:js|cjs|json)$/i, '')).toLowerCase()}.js`;
                        const altMatches = fileMapByBasename.get(targetBase) || [];
                        const hint = altMatches.length
                            ? ` (possible match: ${altMatches.join(', ')})`
                            : '';
                        brokenImports.push(`${relJs}:${idx + 1} require('${spec}') -> NOT FOUND${hint}`);
                    }
                }

                // Check 3rd-party npm package imports
                const npmMatches = line.matchAll(/(?:require\s*\(\s*['"]|from\s+['"]|import\s*\(\s*['"])([^'"]+)['"]/g);
                for (const m of npmMatches) {
                    const rawSpec = m[1].trim();
                    if (rawSpec.startsWith('.') || rawSpec.startsWith('/') || rawSpec.startsWith('\\')) continue;
                    let pkg = rawSpec.startsWith('@') ? rawSpec.split('/').slice(0, 2).join('/') : rawSpec.split('/')[0];
                    if (pkg && !NODE_BUILTIN_MODULES.has(pkg)) {
                        requiredNpmPackages.add(pkg);
                    }
                }
            });
        } catch (_) {}
    }

    let knownDependencies = new Set();
    try {
        const pkgJsonRaw = await fs.readFile(path.join(projectRoot, 'package.json'), 'utf8');
        const parsedPkg = JSON.parse(pkgJsonRaw);
        const allDeps = {
            ...(parsedPkg.dependencies || {}),
            ...(parsedPkg.devDependencies || {}),
        };
        knownDependencies = new Set(Object.keys(allDeps));
    } catch (_) {}

    const missingNpmPackages = [];
    const uninstalledPackages = [];
    for (const pkg of requiredNpmPackages) {
        if (!knownDependencies.has(pkg)) {
            missingNpmPackages.push(pkg);
        }
        const pkgDir = path.join(projectRoot, 'node_modules', pkg);
        if (!fsSync.existsSync(pkgDir)) {
            uninstalledPackages.push(pkg);
        }
    }

    const snippets = [];
    const readSnippet = async (relPath, maxChars = 1400) => {
        if (!relativeFiles.includes(relPath)) return;
        try {
            const raw = await fs.readFile(path.join(projectRoot, relPath), 'utf8');
            const clipped = raw.length > maxChars ? `${raw.slice(0, maxChars)}\n... [truncated]` : raw;
            snippets.push(`--- ${relPath} ---\n${clipped}`);
        } catch (_) {}
    };

    await readSnippet('package.json', 1800);
    await readSnippet('.env', 800);
    await readSnippet('.env.example', 800);
    for (const entryCandidate of ['server.js', 'app.js', 'index.js', 'src/app.js', 'src/server.js']) {
        await readSnippet(entryCandidate, 1400);
    }

    const mentionedRelPaths = text.matchAll(/(?:^|[\s'"`(])((?:src|routes?|controllers?|models?|middlewares?|configs?|config|schemas?|validators?|utils?|services?)[\\/][A-Za-z0-9_.\-\\/]+\.(?:js|cjs|mjs|json))/gi);
    const seenMentioned = new Set(['package.json', '.env', '.env.example', 'server.js', 'app.js', 'index.js', 'src/app.js', 'src/server.js']);
    for (const m of mentionedRelPaths) {
        const rel = m[1].replace(/\\/g, '/');
        if (!seenMentioned.has(rel)) {
            seenMentioned.add(rel);
            await readSnippet(rel, 1200);
        }
    }

    // Also inspect any non-node_modules project file referenced in a pasted stack trace
    const escapedRoot = destination.relativePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const stackFileRegex = new RegExp(`Desktop[\\\\/]${escapedRoot}[\\\\/]([^\\s:'"\\)\\]]+\\.(?:js|cjs|mjs|json))(?::(\\d+))?`, 'gi');
    const stackFrames = [];
    for (const m of text.matchAll(stackFileRegex)) {
        const rel = m[1].replace(/\\/g, '/');
        if (/(?:^|\/)node_modules(?:\/|$)/i.test(rel)) continue;
        stackFrames.push(m[2] ? `${rel}:${m[2]}` : rel);
        if (!seenMentioned.has(rel)) {
            seenMentioned.add(rel);
            await readSnippet(rel, 1600);
        }
    }

    const parts = [
        `[Local Project Diagnostic Snapshot for ${destination.location}/${destination.relativePath}]`,
        `Project files (${relativeFiles.length}): ${relativeFiles.join(', ') || '(empty)'}`,
    ];

    if (stackFrames.length) {
        parts.push(`Stack trace project frames (excluding node_modules): ${[...new Set(stackFrames)].join(', ')}`);
    }

    if (/\b(?:EADDRINUSE|address\s+already\s+in\s+use)\b/i.test(text)) {
        const portMatch = text.match(/(?:address\s+already\s+in\s+use\s+(?:[^:\s]*:)+|port:\s*)(\d{2,5})/i);
        const busyPort = portMatch ? Number(portMatch[1]) : 5000;
        const safePort = busyPort === 5000 ? 5001 : (busyPort === 3000 ? 3001 : busyPort + 1);
        parts.push(
            `EADDRINUSE diagnosis: Port ${busyPort} is already occupied on the host (on macOS, AirPlay Receiver permanently occupies port 5000). `
            + `Action required: Preserve all existing routes/middlewares in the crashing entry file, update .env PORT to ${safePort}, update default fallback port to ${safePort}, and wrap app.listen() with recursive EADDRINUSE retry (startServer(port) -> port + 1). Never write files into node_modules/.`,
        );
    }

    if (brokenImports.length) {
        parts.push(`Broken relative require() imports detected (${brokenImports.length}):\n- ${brokenImports.slice(0, 20).join('\n- ')}`);
    }

    if (missingNpmPackages.length) {
        parts.push(`Missing NPM dependencies in package.json (${missingNpmPackages.length}):\n- ${missingNpmPackages.join(', ')}\n(Action required: Add these dependencies to package.json and run npm install)`);
    } else if (uninstalledPackages.length) {
        parts.push(`NPM packages missing from node_modules (${uninstalledPackages.length}):\n- ${uninstalledPackages.join(', ')}\n(Action required: Run "npm install" to ensure all modules are installed locally)`);
    }

    if (snippets.length) {
        parts.push(`Key inspected file contents:\n${snippets.slice(0, 8).join('\n\n')}`);
    }

    return parts.join('\n\n');
};

const patchListenBlockForEaddrinuse = (sourceCode, safePort) => {
    let updated = String(sourceCode || '');
    // Update hardcoded fallback ports like `|| 5000` or `|| 3000`
    updated = updated.replace(
        /((?:const|let|var)\s+PORT\s*=\s*(?:Number\()?process\.env\.PORT(?:\))?\s*\|\|\s*)(?:3000|5000)\b/g,
        `$1${safePort}`,
    );

    // Already has recursive startServer + EADDRINUSE handler?
    if (/server\.on\(\s*['"]error['"]/.test(updated) && /EADDRINUSE/.test(updated) && /startServer\s*\(/.test(updated)) {
        return updated;
    }

    const startServerHelper = `const startServer = (port) => {
    const server = app.listen(port, () => {
        console.log(\`🚀 Server running on http://localhost:\${port}\`);
    });

    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            const nextPort = port + 1;
            console.warn(\`⚠️ Port \${port} is in use, retrying on port \${nextPort}...\`);
            startServer(nextPort);
        } else {
            console.error('Server error:', err);
        }
    });
};`;

    // Replace existing `if (require.main === module) { ... app.listen(...); ... }` block
    const guardedListenRegex = /if\s*\(\s*require\.main\s*===\s*module\s*\)\s*\{[\s\S]*?app\.listen\([\s\S]*?\}\s*\)\s*;?[\s\S]*?\}/;
    if (guardedListenRegex.test(updated)) {
        return updated.replace(
            guardedListenRegex,
            `${startServerHelper}\n\nif (require.main === module) {\n    startServer(PORT);\n}`,
        );
    }

    // Replace standalone `const server = app.listen(...)` or `app.listen(...)`
    const standaloneListenRegex = /(?:const\s+\w+\s*=\s*)?app\.listen\s*\([\s\S]*?\)\s*;/;
    if (standaloneListenRegex.test(updated)) {
        return updated.replace(
            standaloneListenRegex,
            `${startServerHelper}\n\nstartServer(typeof PORT !== 'undefined' ? PORT : ${safePort});`,
        );
    }

    return updated;
};

const buildDeterministicLocalBugFixPlan = async (goalPrompt, effectiveDestination) => {
    if (!LOCAL_DESKTOP_OUTPUT_ENABLED) return null;
    const text = String(goalPrompt || '');
    if (!isRuntimeCrashOrErrorReport(text) && !/\b(?:fix|bug|error|crash|repair|debug|eaddrinuse|cannot\s+find\s+module|module_not_found)\b/i.test(text)) {
        return null;
    }

    const destination = normalizeLocalDestination(effectiveDestination);
    if (!destination || destination.location !== 'Desktop' || !destination.relativePath) {
        return null;
    }

    const desktopRoot = path.join(os.homedir(), 'Desktop');
    const projectRoot = path.resolve(desktopRoot, destination.relativePath);
    if (!projectRoot.startsWith(desktopRoot + path.sep)) {
        return null;
    }

    try {
        const stats = await fs.stat(projectRoot);
        if (!stats.isDirectory()) return null;
    } catch (_) {
        return null;
    }

    const projRel = destination.relativePath;
    const tasks = [];
    const fileTaskKeys = [];
    let packageUpdateTask = null;
    const readIfExists = async (rel) => {
        try {
            return await fs.readFile(path.join(projectRoot, rel), 'utf8');
        } catch (_) {
            return null;
        }
    };

    // Resolve the entry file from the project that is actually on the Desktop.
    // A generated verification task must not assume `server.js` when the project
    // uses a `src/server.js` layout; that mismatch is what made Kairo report a
    // successful repair while `npm run dev` still crashed locally.
    const hasProjectFile = async (relativePath) => {
        if (!relativePath || path.isAbsolute(relativePath)) return false;
        try {
            const stats = await fs.stat(path.resolve(projectRoot, relativePath));
            return stats.isFile();
        } catch (_) {
            return false;
        }
    };
    const extractScriptEntry = (script) => {
        const match = String(script || '').match(/\b(?:node|nodemon)\s+(?:(?:--[^\s]+)\s+)*["']?([^"'\s;&|]+\.(?:c?js|mjs))["']?/i);
        return match ? match[1].replace(/\\/g, '/') : '';
    };

    let packageJson = null;
    const packageJsonRaw = await readIfExists('package.json');
    if (packageJsonRaw) {
        try {
            packageJson = JSON.parse(packageJsonRaw);
        } catch (_) {
            packageJson = null;
        }
    }

    const entryCandidates = [
        packageJson?.main,
        extractScriptEntry(packageJson?.scripts?.start),
        extractScriptEntry(packageJson?.scripts?.dev),
        'src/server.js',
        'server.js',
        'src/app.js',
        'app.js',
        'src/index.js',
        'index.js',
        'main.js',
    ].filter(Boolean);
    const uniqueEntryCandidates = [...new Set(entryCandidates)];
    const existingEntryCandidates = [];
    for (const candidate of uniqueEntryCandidates) {
        if (await hasProjectFile(candidate)) existingEntryCandidates.push(candidate);
    }

    const entryHasListener = async (candidate) => {
        const source = await readIfExists(candidate);
        return source !== null && /\.listen\s*\(/.test(source);
    };
    let entryForCheck = '';
    for (const candidate of existingEntryCandidates) {
        if (await entryHasListener(candidate)) {
            entryForCheck = candidate;
            break;
        }
    }

    // Some generated projects contain only an exported Express app in
    // src/server.js or src/app.js. Create the missing root runtime entry once,
    // instead of claiming that a syntax-only check means the app can start.
    let runtimeWrapperTaskKey = null;
    if (!entryForCheck && existingEntryCandidates.length && !(await hasProjectFile('server.js'))) {
        const appModule = existingEntryCandidates.find((candidate) => /(?:^|\/)(?:app|server|index)\.(?:c?js|mjs)$/i.test(candidate))
            || existingEntryCandidates[0];
        const requirePath = `./${appModule.replace(/\.(?:c?js|mjs)$/i, '')}`;
        entryForCheck = 'server.js';
        runtimeWrapperTaskKey = getUniqueNodeKey(tasks, 'create_server_runtime_entry');
        tasks.push({
            nodeKey: runtimeWrapperTaskKey,
            title: `Create ${projRel}/server.js runtime entry`,
            instruction: `Create a small CommonJS runtime entry that imports the existing Express app from ${appModule} and starts it on process.env.PORT or 5001 without changing the app module.`,
            dependencies: [],
            assignedTool: 'fileManager',
            toolInput: {
                action: 'createDesktopFile',
                mode: 'create',
                path: `${projRel}/server.js`,
                content: `require('dotenv').config();
const importedApp = require('${requirePath}');
const app = importedApp?.default || importedApp?.app || importedApp;
const PORT = Number(process.env.PORT) || 5001;

if (!app || typeof app.listen !== 'function') {
    throw new TypeError('The Express app module must export an app with a listen() method.');
}

const server = app.listen(PORT, () => {
    console.log(\`Server running on http://localhost:\${PORT}\`);
});

module.exports = server;
`,
            },
        });
        fileTaskKeys.push(runtimeWrapperTaskKey);
    }

    if (!entryForCheck) entryForCheck = existingEntryCandidates[0] || 'index.js';

    if (packageJson && ((await hasProjectFile(entryForCheck)) || runtimeWrapperTaskKey)) {
        const packageUpdate = {...packageJson};
        const startEntry = extractScriptEntry(packageJson.scripts?.start);
        const devEntry = extractScriptEntry(packageJson.scripts?.dev);
        const needsMainUpdate = packageJson.main !== entryForCheck || !(await hasProjectFile(packageJson.main));
        const needsStartUpdate = !packageJson.scripts?.start || startEntry !== entryForCheck || !(await hasProjectFile(startEntry));
        const needsDevUpdate = !packageJson.scripts?.dev || devEntry !== entryForCheck || !(await hasProjectFile(devEntry));

        if (needsMainUpdate || needsStartUpdate || needsDevUpdate) {
            packageUpdate.main = entryForCheck;
            packageUpdate.scripts = {...(packageUpdate.scripts || {})};
            if (needsStartUpdate) packageUpdate.scripts.start = `node ${entryForCheck}`;
            if (needsDevUpdate) packageUpdate.scripts.dev = `nodemon ${entryForCheck}`;

            const nodeKey = getUniqueNodeKey(tasks, 'fix_package_json_entrypoint');
            packageUpdateTask = {
                nodeKey,
                title: `Fix ${projRel}/package.json entrypoint and scripts`,
                instruction: `Keep all existing package.json settings, but point main, start, and dev to the runnable ${entryForCheck} entry file.`,
                dependencies: runtimeWrapperTaskKey ? [runtimeWrapperTaskKey] : [],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopFile',
                    mode: 'update',
                    path: `${projRel}/package.json`,
                    content: JSON.stringify(packageUpdate, null, 2) + '\n',
                },
            };
            tasks.push(packageUpdateTask);
            fileTaskKeys.push(nodeKey);
        }
    }

    const isEaddrinuse = /\b(?:EADDRINUSE|address\s+already\s+in\s+use)\b/i.test(text);
    const isModuleNotFound = /\b(?:MODULE_NOT_FOUND|Cannot\s+find\s+module)\b/i.test(text);

    // 1. Diagnose and fix EADDRINUSE in-place (preserving real project code!)
    if (isEaddrinuse) {
        const portMatch = text.match(/(?:address\s+already\s+in\s+use\s+(?:[^:\s]*:)+|port:\s*)(\d{2,5})/i);
        const busyPort = portMatch ? Number(portMatch[1]) : 5000;
        const safePort = busyPort === 5000 ? 5001 : (busyPort === 3000 ? 3001 : busyPort + 1);

        // Update .env and .env.example PORT if they point to the busy port
        for (const envFile of ['.env', '.env.example']) {
            const envContent = await readIfExists(envFile);
            if (envContent !== null) {
                const updatedEnv = /^\s*PORT\s*=/m.test(envContent)
                    ? envContent.replace(/^\s*PORT\s*=\s*\d+/m, `PORT=${safePort}`)
                    : `PORT=${safePort}\n${envContent}`;
                if (updatedEnv !== envContent) {
                    const nodeKey = getUniqueNodeKey(tasks, `fix_${envFile.replace(/[^a-z0-9]+/gi, '_').toLowerCase()}`);
                    tasks.push({
                        nodeKey,
                        title: `Update PORT in ${projRel}/${envFile} to ${safePort}`,
                        instruction: `Update ${projRel}/${envFile} to use non-conflicting PORT=${safePort} instead of busy port ${busyPort}.`,
                        dependencies: [],
                        assignedTool: 'fileManager',
                        toolInput: {
                            action: 'createDesktopFile',
                            mode: 'update',
                            path: `${projRel}/${envFile}`,
                            content: updatedEnv,
                        },
                    });
                    fileTaskKeys.push(nodeKey);
                }
            }
        }

        // Update entry files (app.js, server.js, src/app.js, src/server.js) in-place with recursive EADDRINUSE retry
        const entryCandidates = ['app.js', 'server.js', 'index.js', 'src/app.js', 'src/server.js'];
        for (const entryRel of entryCandidates) {
            const content = await readIfExists(entryRel);
            if (content !== null && /app\.listen\s*\(/.test(content)) {
                const patched = patchListenBlockForEaddrinuse(content, safePort);
                if (patched !== content) {
                    const nodeKey = getUniqueNodeKey(tasks, `fix_${entryRel.replace(/[^a-z0-9]+/gi, '_').toLowerCase()}`);
                    tasks.push({
                        nodeKey,
                        title: `Add automatic EADDRINUSE port fallback in ${projRel}/${entryRel}`,
                        instruction: `Preserve all existing code in ${projRel}/${entryRel} and add recursive startServer(port) EADDRINUSE handling with safe default port ${safePort}.`,
                        dependencies: [],
                        assignedTool: 'fileManager',
                        toolInput: {
                            action: 'createDesktopFile',
                            mode: 'update',
                            path: `${projRel}/${entryRel}`,
                            content: patched,
                        },
                    });
                    fileTaskKeys.push(nodeKey);
                }
            }
        }
    }

    // 2. Diagnose and fix missing relative modules or uninstalled npm packages
    const missingModuleMatch = text.match(/Cannot\s+find\s+module\s+['"]([^'"]+)['"]/i);
    let needsNpmInstall = false;
    if (isModuleNotFound && missingModuleMatch) {
        const missingSpec = missingModuleMatch[1].trim();
        if (!missingSpec.startsWith('.') && !missingSpec.startsWith('/')) {
            // Missing third-party npm package!
            const pkgName = missingSpec.startsWith('@')
                ? missingSpec.split('/').slice(0, 2).join('/')
                : missingSpec.split('/')[0];
            const pkgRaw = await readIfExists('package.json');
            if (pkgRaw) {
                try {
                    const pkgObj = packageUpdateTask
                        ? JSON.parse(packageUpdateTask.toolInput.content)
                        : JSON.parse(pkgRaw);
                    pkgObj.dependencies = pkgObj.dependencies || {};
                    if (!pkgObj.dependencies[pkgName]) {
                        pkgObj.dependencies[pkgName] = 'latest';
                        if (packageUpdateTask) {
                            packageUpdateTask.title = `Fix ${projRel}/package.json entrypoint, scripts, and dependencies`;
                            packageUpdateTask.instruction = `Keep existing package.json settings, point main/start/dev to the runnable ${entryForCheck} entry file, and add the missing dependency "${pkgName}".`;
                            packageUpdateTask.toolInput.content = JSON.stringify(pkgObj, null, 2) + '\n';
                        } else {
                            const nodeKey = getUniqueNodeKey(tasks, 'update_package_json_deps');
                            tasks.push({
                                nodeKey,
                                title: `Add missing dependency "${pkgName}" to ${projRel}/package.json`,
                                instruction: `Add "${pkgName}" to dependencies in ${projRel}/package.json.`,
                                dependencies: [],
                                assignedTool: 'fileManager',
                                toolInput: {
                                    action: 'createDesktopFile',
                                    mode: 'update',
                                    path: `${projRel}/package.json`,
                                    content: JSON.stringify(pkgObj, null, 2) + '\n',
                                },
                            });
                            fileTaskKeys.push(nodeKey);
                        }
                    }
                } catch (_) {}
            }
            needsNpmInstall = true;
        } else {
            // Missing relative file (e.g. ../services/itemService) -> create it using production generator
            const escapedRoot = projRel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const callerMatch = text.match(new RegExp(`Desktop[\\\\/]${escapedRoot}[\\\\/]([^\\s:'"\\)\\]]+\\.js)`, 'i'));
            const callerRel = callerMatch && !/node_modules/i.test(callerMatch[1]) ? callerMatch[1].replace(/\\/g, '/') : 'app.js';
            const resolvedTarget = path.resolve(projectRoot, path.dirname(callerRel), missingSpec);
            const targetWithExt = /\.js$/i.test(resolvedTarget) ? resolvedTarget : `${resolvedTarget}.js`;
            const isPlannedRuntimeEntry = runtimeWrapperTaskKey
                && path.resolve(targetWithExt) === path.resolve(projectRoot, 'server.js');
            if (targetWithExt.startsWith(projectRoot + path.sep) && !fsSync.existsSync(targetWithExt) && !isPlannedRuntimeEntry) {
                const targetRel = path.relative(projectRoot, targetWithExt).replace(/\\/g, '/');
                const fullRel = `${projRel}/${targetRel}`;
                const nodeKey = getUniqueNodeKey(tasks, `create_${targetRel.replace(/[^a-z0-9]+/gi, '_').toLowerCase()}`);
                tasks.push({
                    nodeKey,
                    title: `Create missing module ${fullRel}`,
                    instruction: `Create the missing module ${fullRel} required by ${callerRel}.`,
                    dependencies: [],
                    assignedTool: 'fileManager',
                    toolInput: {
                        action: 'createDesktopFile',
                        mode: 'create',
                        path: fullRel,
                        content: generateDynamicProductionCode(fullRel, goalPrompt, projRel),
                    },
                });
                fileTaskKeys.push(nodeKey);
            }
        }
    }

    if (!tasks.length && !needsNpmInstall) {
        return null;
    }

    let verifyDeps = [...fileTaskKeys];
    if (needsNpmInstall) {
        tasks.push({
            nodeKey: 'npm_install_missing_deps',
            title: `Install dependencies in ${projRel}`,
            instruction: `Run npm install inside Desktop/${projRel} to install missing packages.`,
            dependencies: [...fileTaskKeys],
            assignedTool: 'executeCommand',
            toolInput: {
                command: 'npm install',
                cwd: `Desktop/${projRel}`,
                desktop: true,
            },
        });
        verifyDeps = ['npm_install_missing_deps'];
    }

    tasks.push({
        nodeKey: 'verify_local_fix_syntax',
        title: `Verify ${projRel}/${entryForCheck} syntax`,
        instruction: `Verify JavaScript syntax of ${entryForCheck} inside Desktop/${projRel}.`,
        dependencies: verifyDeps,
        assignedTool: 'executeCommand',
        toolInput: {
            command: `node -c ${entryForCheck}`,
            cwd: `Desktop/${projRel}`,
            desktop: true,
        },
    });

    return {
        workflowTitle: `Diagnose and Fix ${projRel}`,
        summary: `Analyzed local project Desktop/${projRel} in-place, patched the detected runtime error without overwriting existing project logic, and verified syntax.`,
        tasks,
    };
};

const generateDeterministicNodeProjectTasks = (goalPrompt, effectiveDestination) => {
    const text = String(goalPrompt || '');
    const dest = normalizeLocalDestination(effectiveDestination);
    const inferred = cleanRelativeDirectoryPath(inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt));
    let projectRoot = dest?.relativePath || inferred;

    if (!projectRoot) {
        const destMatch = text.match(/\b(?:desktop|folder|directory|project)[\\/]+([A-Za-z0-9._-]+)/i);
        projectRoot = destMatch ? cleanRelativeDirectoryPath(destMatch[1]) : 'Student-Backend';
    }
    if (!projectRoot || projectRoot === '.' || projectRoot === 'Desktop') {
        projectRoot = 'Student-Backend';
    }

    const isSchool = /student|school|course|teacher|grade|attendance/i.test(text) || /student|school/i.test(projectRoot);
    const entityName = isSchool ? 'student' : 'item';

    const rootTaskKey = 'create_project_root_dir';
    const tasks = [
        {
            nodeKey: rootTaskKey,
            title: `Create Desktop directory ${projectRoot}`,
            instruction: `Create the ${projectRoot} project directory on the local Desktop.`,
            dependencies: [],
            assignedTool: 'fileManager',
            toolInput: {
                action: 'createDesktopDirectory',
                path: projectRoot,
            },
        },
    ];

    const subDirs = ['config', 'controllers', 'models', 'services', 'routes', 'middlewares'];
    for (const dir of subDirs) {
        const key = `create_${dir}_dir`;
        tasks.push({
            nodeKey: key,
            title: `Create ${dir} directory`,
            instruction: `Create the ${dir} directory inside Desktop/${projectRoot}.`,
            dependencies: [rootTaskKey],
            assignedTool: 'fileManager',
            toolInput: {
                action: 'createDesktopDirectory',
                path: `${projectRoot}/${dir}`,
            },
        });
    }

    const filesToGenerate = [
        'package.json',
        '.env',
        '.env.example',
        '.gitignore',
        'app.js',
        'server.js',
        'config/db.js',
        'config/env.js',
        'middlewares/auth.js',
        'middlewares/validate.js',
        `models/${entityName}Model.js`,
        `services/${entityName}Service.js`,
        `controllers/${entityName}Controller.js`,
        `routes/${entityName}Routes.js`,
        'schema.sql',
        'README.md',
    ];

    for (const relFile of filesToGenerate) {
        const fullRelPath = `${projectRoot}/${relFile}`;
        const content = generateDynamicProductionCode(fullRelPath, goalPrompt, projectRoot);
        const nodeKey = `create_${relFile.replace(/[^a-zA-Z0-9]+/g, '_').toLowerCase()}`;
        tasks.push({
            nodeKey,
            title: `Create ${relFile}`,
            instruction: `Create ${relFile} inside Desktop/${projectRoot}.`,
            dependencies: [rootTaskKey],
            assignedTool: 'fileManager',
            toolInput: {
                action: 'createDesktopFile',
                mode: 'create',
                path: fullRelPath,
                content,
            },
        });
    }

    const packageTaskKey = 'create_package_json';
    tasks.push({
        nodeKey: 'npm_install_deps',
        title: 'Install dependencies',
        instruction: 'Run npm install to install project dependencies.',
        dependencies: [packageTaskKey],
        assignedTool: 'executeCommand',
        toolInput: {
            command: 'npm install',
            cwd: `Desktop/${projectRoot}`,
            desktop: true,
        },
    });

    tasks.push({
        nodeKey: 'verify_server_syntax',
        title: 'Verify server syntax',
        instruction: 'Verify JavaScript syntax with node -c server.js.',
        dependencies: ['npm_install_deps'],
        assignedTool: 'executeCommand',
        toolInput: {
            command: 'node -c server.js',
            cwd: `Desktop/${projectRoot}`,
            desktop: true,
        },
    });

    return tasks;
};

// Build a complete task graph directly from a large explicit project tree.
// This is intentionally deterministic: the user already supplied the
// acceptance criteria, so waiting for another model response to rediscover
// the paths only delays task creation and makes the UI appear stuck.
const buildDeterministicExplicitProjectTreePlan = (goalPrompt, effectiveDestination) => {
    const layout = extractProjectTreeLayout(goalPrompt);
    if (!layout.files.length && !layout.directories.length) {
        return null;
    }

    const destination = normalizeLocalDestination(effectiveDestination);
    const inferredRoot = cleanRelativeDirectoryPath(
        inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt),
    );
    const projectRoot = destination?.relativePath
        || inferredRoot
        || layout.rootName
        || layout.directories[0]?.split('/')[0]
        || layout.files[0]?.split('/')[0]
        || 'Student-Backend';

    const rootTaskKey = 'create_project_root_dir';
    const tasks = [{
        nodeKey: rootTaskKey,
        title: `Create Desktop directory ${projectRoot}`,
        instruction: `Create the ${projectRoot} project directory on the local Desktop.`,
        dependencies: [],
        assignedTool: 'fileManager',
        toolInput: {
            action: 'createDesktopDirectory',
            path: projectRoot,
        },
    }];
    const directoryTasks = new Map([[projectRoot.toLowerCase(), tasks[0]]]);

    const directoryPaths = new Set();
    for (const relativeDirectory of layout.directories) {
        const canonicalDirectory = canonicalizeProjectPath(relativeDirectory, projectRoot);
        if (canonicalDirectory) directoryPaths.add(canonicalDirectory);
    }
    for (const relativeFile of layout.files) {
        const canonicalFile = canonicalizeProjectPath(relativeFile, projectRoot);
        if (!canonicalFile) continue;
        const segments = canonicalFile.split('/');
        for (let index = 1; index < segments.length; index += 1) {
            directoryPaths.add(segments.slice(0, index).join('/'));
        }
    }

    const orderedDirectories = [...directoryPaths]
        .filter((directoryPath) => directoryPath.toLowerCase() !== projectRoot.toLowerCase())
        .sort((left, right) => left.split('/').length - right.split('/').length);

    for (const directoryPath of orderedDirectories) {
        const parentPath = directoryPath.slice(0, directoryPath.lastIndexOf('/')) || projectRoot;
        const parentTask = directoryTasks.get(parentPath.toLowerCase()) || tasks[0];
        const nodeKey = getUniqueNodeKey(tasks, `create_${directoryPath.replace(/[^A-Za-z0-9]+/g, '_').toLowerCase()}_dir`);
        const directoryTask = {
            nodeKey,
            title: `Create Desktop directory ${directoryPath}`,
            instruction: `Create the requested directory ${directoryPath} inside Desktop/${projectRoot}.`,
            dependencies: [parentTask.nodeKey],
            assignedTool: 'fileManager',
            toolInput: {
                action: 'createDesktopDirectory',
                path: directoryPath,
            },
        };
        tasks.push(directoryTask);
        directoryTasks.set(directoryPath.toLowerCase(), directoryTask);
    }

    const requestedFiles = [...new Set(layout.files
        .map((relativeFile) => canonicalizeProjectPath(relativeFile, projectRoot))
        .filter(Boolean))];
    const fileTasks = new Map();

    for (const filePath of requestedFiles) {
        const parentPath = filePath.slice(0, filePath.lastIndexOf('/')) || projectRoot;
        const parentTask = directoryTasks.get(parentPath.toLowerCase()) || tasks[0];
        const nodeKey = getUniqueNodeKey(tasks, `create_${filePath.replace(/[^A-Za-z0-9]+/g, '_').toLowerCase()}`);
        const fileTask = {
            nodeKey,
            title: `Create ${filePath}`,
            instruction: `Create ${filePath} with complete content derived from the requested Student Management System requirements.`,
            dependencies: [parentTask.nodeKey],
            assignedTool: 'fileManager',
            toolInput: {
                action: 'createDesktopFile',
                mode: 'create',
                path: filePath,
                content: generateDynamicProductionCode(filePath, goalPrompt, projectRoot),
            },
        };
        tasks.push(fileTask);
        fileTasks.set(filePath.toLowerCase(), fileTask);
    }

    const packageTask = fileTasks.get(`${projectRoot.toLowerCase()}/package.json`);
    if (packageTask) {
        tasks.push({
            nodeKey: 'npm_install_deps',
            title: 'Install project dependencies',
            instruction: `Run npm install inside Desktop/${projectRoot}.`,
            dependencies: [packageTask.nodeKey],
            assignedTool: 'executeCommand',
            toolInput: {
                command: 'npm install',
                cwd: `Desktop/${projectRoot}`,
                desktop: true,
            },
        });
    }

    const serverFile = fileTasks.get(`${projectRoot.toLowerCase()}/server.js`);
    const appFile = fileTasks.get(`${projectRoot.toLowerCase()}/app.js`);
    if (serverFile || appFile) {
        const entryFile = serverFile ? 'server.js' : 'app.js';
        const installTask = tasks.find((task) => task.nodeKey === 'npm_install_deps');
        tasks.push({
            nodeKey: 'verify_entry_syntax',
            title: `Verify ${entryFile} syntax`,
            instruction: `Verify JavaScript syntax with node -c ${entryFile}.`,
            dependencies: [installTask?.nodeKey, (serverFile || appFile).nodeKey].filter(Boolean),
            assignedTool: 'executeCommand',
            toolInput: {
                command: `node -c ${entryFile}`,
                cwd: `Desktop/${projectRoot}`,
                desktop: true,
            },
        });
    }

    return normalizePlan({
        workflowTitle: `Create ${projectRoot} Student Management Backend`,
        summary: `Create every requested directory and file for the Node.js + Express Student Management System in Desktop/${projectRoot}.`,
        tasks,
    }, {
        goalPrompt,
        localDestination: `Desktop/${projectRoot}`,
    });
};

const buildPlanningGoalPrompt = (goalPrompt, localDestination, diagnosticSnapshot = '') => {
    const destination = normalizeLocalDestination(localDestination);
    if (!destination) return goalPrompt;

    const base = `${goalPrompt}\n\n[Follow-up execution context: Target local folder is "${destination.location}/${destination.relativePath}". Work inside this project directory.]`;
    return diagnosticSnapshot ? `${base}\n\n${diagnosticSnapshot}` : base;
};

const planWorkflowRun = async ({
    runId,
    goalPrompt,
    images = [],
    localDestination = '',
    userId,
    io = null,
    scheduler = null,
    isAborted = null,
}) => {
    const throwIfAborted = () => {
        if (typeof isAborted === 'function' && isAborted()) {
            const error = new Error('Workflow planning was cancelled by the client.');
            error.code = 'WORKFLOW_ABORTED';
            throw error;
        }
    };

    throwIfAborted();
    console.log(`\n🧠 [Planner 1.0] Starting Goal Decomposition for Run: ${runId}`);

    emitWorkflowEvent({
        io,
        runId,
        event: 'planning_started',
        source: 'PLANNER',
        payload: {
            runId,
            goalPrompt,
            status: 'PLANNING',
        },
    });

    let effectiveDestination = localDestination;
    const urlMatches = String(goalPrompt || '').match(/https?:\/\/([a-z0-9_-]+)/i);
    if (urlMatches) {
        const urlDomain = urlMatches[1].toLowerCase().replace(/[^a-z0-9]/g, '');
        const destNorm = String(localDestination || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        // If localDestination does not match the URL domain, ignore it and search Desktop
        if (!destNorm || (!destNorm.includes(urlDomain) && !urlDomain.includes(destNorm))) {
            const matchedProject = await findMatchingDesktopProject(goalPrompt);
            if (matchedProject) {
                effectiveDestination = matchedProject;
            }
        }
    } else {
        // Check if goalPrompt explicitly specifies a project name or project tree layout
        const GENERIC_SUBFOLDER_NAMES = new Set([
            'data', 'src', 'public', 'config', 'configs', 'controllers', 'controller',
            'models', 'model', 'routes', 'route', 'services', 'service', 'middlewares',
            'middleware', 'validators', 'validator', 'utils', 'util', 'helpers',
            'views', 'tests', 'test', 'dist', 'build', 'assets', 'css', 'js',
            'scripts', 'app', 'api', 'lib', 'uploads', 'migrations', 'seeders',
            'constants', 'jobs',
        ]);
        const IGNORED_PROJECT_WORDS = new Set([
            'the', 'this', 'a', 'an', 'new', 'for', 'our', 'all', 'any',
            'your', 'my', 'local', 'desktop', 'folder', 'directory', 'project',
        ]);

        const explicitTree = extractProjectTreeLayout(goalPrompt);
        const stackDesktopMatch = String(goalPrompt || '').match(
            /(?:\/Users\/[^/\s]+\/|\/home\/[^/\s]+\/|~\/|\b)Desktop[\\/]([A-Za-z0-9._-]+)(?:[\\/]|[\s:'"`)\]]|$)/i,
        );
        const terminalPromptMatch = String(goalPrompt || '').match(
            /[A-Za-z0-9._-]+@[A-Za-z0-9._-]+\s+([A-Za-z0-9._-]+)\s+[%$#]/,
        );
        const stackProjectCandidate = stackDesktopMatch?.[1] || terminalPromptMatch?.[1] || null;
        const stackProjectName = (
            stackProjectCandidate
            && !IGNORED_PROJECT_WORDS.has(stackProjectCandidate.toLowerCase())
            && !GENERIC_SUBFOLDER_NAMES.has(stackProjectCandidate.toLowerCase())
        ) ? stackProjectCandidate : null;

        const namedFolderMatch = String(goalPrompt || '').match(
            /\b(?:folder|directory|project)\s+(?:named|called|name(?:\s+is|['’]s)?)\s*[:=-]?\s*["'`*]?([A-Za-z0-9][A-Za-z0-9._-]{1,})["'`*]?/i,
        );
        const calledMatch = namedFolderMatch || String(goalPrompt || '').match(
            /\b(?:called|named)\s+["'`*]?([A-Za-z0-9][A-Za-z0-9._-]{1,})["'`*]?/i,
        );
        const proseProjectName = (
            calledMatch
            && !IGNORED_PROJECT_WORDS.has(calledMatch[1].toLowerCase())
            && !GENERIC_SUBFOLDER_NAMES.has(calledMatch[1].toLowerCase())
        ) ? calledMatch[1] : null;

        const treeRootHeader = (
            explicitTree.rootName
            && explicitTree.rootName.length >= 2
            && !explicitTree.rootName.includes('.')
            && !GENERIC_SUBFOLDER_NAMES.has(explicitTree.rootName.toLowerCase())
        ) ? explicitTree.rootName : null;

        const firstTreeDir = explicitTree.directories[0]?.split('/')[0]
            || (explicitTree.files[0]?.includes('/') ? explicitTree.files[0].split('/')[0] : null);
        const treeProjectName = (
            firstTreeDir
            && firstTreeDir.length >= 2
            && !firstTreeDir.includes('.')
            && !GENERIC_SUBFOLDER_NAMES.has(firstTreeDir.toLowerCase())
        ) ? firstTreeDir : null;

        const explicitProjectName = stackProjectName || proseProjectName || treeRootHeader || treeProjectName;

        if (explicitProjectName) {
            const explicitNorm = explicitProjectName.toLowerCase().replace(/[^a-z0-9]/g, '');
            const destNorm = String(effectiveDestination || '').toLowerCase().replace(/[^a-z0-9]/g, '');
            // If current effectiveDestination belongs to an entirely different project (e.g. Coffee-Shop-API vs Airpord), override it!
            if (!destNorm || (!destNorm.includes(explicitNorm) && !explicitNorm.includes(destNorm))) {
                effectiveDestination = `Desktop/${explicitProjectName}`;
            }
        } else if (!effectiveDestination) {
            effectiveDestination = await findMatchingDesktopProject(goalPrompt);
        }
    }
    throwIfAborted();
    const hasImages = Array.isArray(images) && images.length > 0;
    const explicitTreeFiles = extractProjectTreeLayout(goalPrompt).files;
    const useExplicitTreeFastPath = !hasImages
        && isNodeProjectSetupRequest(goalPrompt)
        && explicitTreeFiles.length >= 12;
    const hasRemoteUrlRepairIntent = Boolean(
        String(goalPrompt || '').match(/https?:\/\/[^\s]+/i)
        && /\b(?:review|modify|fix|update|repair|troubleshoot|debug|solve|check|cannot\s+get|404|error)\b/i.test(String(goalPrompt || '')),
    );
    let diagnosticSnapshot = '';
    let planningGoalPrompt = '';
    let validatedPlan = null;

    // Explicit removals are deterministic and must not wait for the LLM
    // planner or project diagnostics. This also prevents a delete request
    // from remaining in a loading state while unrelated planning retries run.
    if (!validatedPlan && isRemovalRequest(goalPrompt) && extractRemovalTarget(goalPrompt)) {
        throwIfAborted();
        planningGoalPrompt = buildPlanningGoalPrompt(goalPrompt, effectiveDestination);
        const deterministicRemovalPlan = buildDeterministicRemovalPlan(
            planningGoalPrompt,
            effectiveDestination,
        );
        if (deterministicRemovalPlan) {
            const removalValidation = validatePlan(deterministicRemovalPlan, {
                goalPrompt: planningGoalPrompt,
                localDestination: effectiveDestination,
            });
            if (removalValidation.success) {
                validatedPlan = removalValidation.data;
                console.log('⚡ [Planner Removal Fast Path] Prepared ' + validatedPlan.tasks.length + ' delete task.');
            } else {
                console.warn('⚠️ [Planner Removal Fast Path] Falling back to the regular planner:', removalValidation.error.message);
            }
        }
    }

    // Fast path for deterministic local runtime crashes (including MODULE_NOT_FOUND)
    // Inspects real local files on Desktop and patches them in-place without
    // spending several LLM attempts on a problem that can be verified locally.
    if (effectiveDestination && isRuntimeCrashOrErrorReport(String(goalPrompt || ''))) {
        throwIfAborted();
        const localBugFixPlan = await buildDeterministicLocalBugFixPlan(goalPrompt, effectiveDestination);
        if (localBugFixPlan && localBugFixPlan.tasks?.length) {
            planningGoalPrompt = buildPlanningGoalPrompt(goalPrompt, effectiveDestination);
            const localFixValidation = validatePlan(localBugFixPlan, {
                goalPrompt: planningGoalPrompt,
                localDestination: effectiveDestination,
            });
            if (localFixValidation.success) {
                validatedPlan = localFixValidation.data;
                console.log(`⚡ [Planner Local Bug-Fix Fast Path] Prepared ${validatedPlan.tasks.length} in-place repair tasks for ${effectiveDestination}.`);
            }
        }
    }

    // URL repair requests already have a bounded, verifiable workflow shape.
    // Do not spend multiple Gemini attempts discovering the same route-fix,
    // Vercel-routing, syntax-check, Git, and live-HTTP verification steps.
    if (!validatedPlan && hasRemoteUrlRepairIntent) {
        throwIfAborted();
        planningGoalPrompt = buildPlanningGoalPrompt(goalPrompt, effectiveDestination);
        const deterministicServerTasks = normalizeServerReviewAndFixTasks(
            [],
            planningGoalPrompt,
            effectiveDestination,
        );

        if (deterministicServerTasks?.length) {
            const deterministicServerPlan = {
                workflowTitle: 'Repair and verify deployed server',
                summary: `Diagnose ${String(goalPrompt).match(/https?:\/\/[^\s]+/i)?.[0] || 'the live endpoint'}, repair the local server configuration, and verify the deployed HTTP response.`,
                tasks: deterministicServerTasks,
            };
            const deterministicValidation = validatePlan(deterministicServerPlan, {
                goalPrompt: planningGoalPrompt,
                localDestination: effectiveDestination,
            });

            if (deterministicValidation.success) {
                validatedPlan = deterministicValidation.data;
                console.log(`⚡ [Planner URL Fast Path] Prepared ${validatedPlan.tasks.length} repair and verification tasks without an LLM call.`);
            } else {
                console.warn('⚠️ [Planner URL Fast Path] Falling back to the regular planner:', deterministicValidation.error.message);
            }
        }
    }

    if (!validatedPlan && useExplicitTreeFastPath) {
        throwIfAborted();
        console.log(`⚡ [Planner Fast Path] Building ${explicitTreeFiles.length} explicit project-file tasks without an initial full-plan LLM call.`);
        planningGoalPrompt = buildPlanningGoalPrompt(goalPrompt, effectiveDestination);
        const deterministicPlan = buildDeterministicExplicitProjectTreePlan(
            planningGoalPrompt,
            effectiveDestination,
        );
        const fastPathValidation = validatePlan(deterministicPlan, {
            goalPrompt: planningGoalPrompt,
            localDestination: effectiveDestination,
        });
        if (fastPathValidation.success) {
            validatedPlan = fastPathValidation.data;
            console.log(`✅ [Planner Fast Path] Prepared ${validatedPlan.tasks.length} directory, file, and verification tasks.`);
        } else {
            console.warn('⚠️ [Planner Fast Path] Falling back to the regular planner:', fastPathValidation.error.message);
        }
    }

    if (!planningGoalPrompt) {
        throwIfAborted();
        diagnosticSnapshot = await buildLocalProjectDiagnosticSnapshot(effectiveDestination, goalPrompt, {hasImages});
        throwIfAborted();
        planningGoalPrompt = buildPlanningGoalPrompt(goalPrompt, effectiveDestination, diagnosticSnapshot);
    }
    const cacheKey = getCacheKey(planningGoalPrompt);

    if (!validatedPlan && !diagnosticSnapshot && !hasImages && planCache.has(cacheKey)) {
        console.log(`⚡ [Planner Cache Hit] Reusing validated DAG plan for goal: "${goalPrompt}"`);
        const cached = planCache.get(cacheKey);
        validatedPlan = normalizePlan(JSON.parse(JSON.stringify(cached)), {
            goalPrompt: planningGoalPrompt,
            localDestination: effectiveDestination,
        });
    }

    if (!validatedPlan) {
        const desktopInstruction = LOCAL_DESKTOP_OUTPUT_ENABLED
            ? `- Local file output is enabled for development. For a request to create a folder directly on the Mac Desktop, use fileManager with {"action":"createDesktopDirectory","path":"requested-folder"}. For a request to rename a Desktop folder, use exactly one fileManager task with {"action":"renameDesktopPath","path":"source-folder","destination":"target-folder","kind":"directory"}; preserve contents and never convert it into a delete task. For a project setup inside that folder, first create the folder with fileManager, then use executeCommand with a relative cwd and desktop:true for the approved package-manager command. To list local assets, use fileManager with {"action":"listDesktopDirectory","path":"requested-folder","imagesOnly":true}; to export a completed project for Finder, use fileManager with {"action":"exportWorkspaceToDesktop","path":"requested-folder"}. For a local Downloads request, use fileManager with {"action":"exportWorkspaceToDownloads","path":"requested-folder"}. If a file-producing workflow does not specify a destination, add exportWorkspaceToDownloads as the final task so the result is available under ~/Downloads/kairo-workflow. Never use executeCommand to create a Desktop directory or to access arbitrary absolute local paths.`
            : '- Host Desktop output is disabled. Use fileManager action createDirectory with a relative path inside the workflow workspace; never target a host Desktop.';
        const explicitTreeFiles = extractProjectTreeLayout(planningGoalPrompt).files;
        const largeTreeInstruction = isNodeProjectSetupRequest(planningGoalPrompt)
            && explicitTreeFiles.length >= 12
            ? '- For a large explicit project tree, keep the initial plan compact: create the requested directory tasks and at most three representative file tasks. Do not emit every source file in this initial response; a bounded completion stage will add complete content for every exact requested file path.'
            : '';
        const technologyInstruction = isPhpProjectSetupRequest(planningGoalPrompt)
            ? '- HARD TECHNOLOGY CONSTRAINT: The user explicitly requested PHP 8+, MySQL, PDO, HTML/CSS/JavaScript, Bootstrap 5, and XAMPP. Generate only PHP server-side files and the exact requested PHP project tree. Never generate Node.js, Express, package.json, package-lock.json, npm tasks, app.js, server.js, CommonJS modules, or Node-style routes/controllers/services. Browser JavaScript under assets/js is allowed. Treat this stack choice as immutable even if another template or prior workflow used Node.js.'
            : '';
        const systemPrompt = `
You are KAIRO, an autonomous AI workflow planner.
Decompose the user goal into a Directed Acyclic Graph (DAG) of executable subtasks.
Available Tools:
1. 'executeCommand' - Run one allowlisted workspace command at a time, such as cat, head, tail, grep, ls, pwd, find, wc, python, python3, pip, pip3, pytest, php, composer, mvn, go, npm, npx, node, and git. For Python projects with a virtual environment, run package operations through the project-local interpreter, for example './venv/bin/python -m pip install -r requirements.txt'. Never replace that with system pip or '--break-system-packages'. Never invent commands such as 'check' or 'list'. For file inspection, prefer fileManager with action 'read' or 'list' so the exact path and filename case are preserved. Never use shell chaining (&&, ||, or ;), pipes, redirects, subshells, or newlines. If multiple commands are needed, create separate dependent executeCommand tasks. Never use executeCommand or mkdir for directory creation; use fileManager instead.
2. 'fileManager' - Create, edit, read, list, delete, or rename files and folders, create workspace directories, access a local Desktop directory, or export a completed workspace to the local Desktop or Downloads when explicitly enabled. Use {"action":"createDirectory","path":"relative/directory"} for workspace directories, {"action":"listDesktopDirectory","path":"requested-folder","imagesOnly":true} to list local Desktop image assets, {"action":"deleteDesktopPath","path":"requested-folder"} for an explicit local Desktop removal request, {"action":"renameDesktopPath","path":"source-folder","destination":"target-folder","kind":"directory"} only for an explicit rename/move request, {"action":"exportWorkspaceToDesktop","path":"requested-folder"} for explicit Desktop output, and {"action":"exportWorkspaceToDownloads","path":"requested-folder"} for local Downloads output.
3. 'webSearch' - Query DuckDuckGo; set toolInput.scrape=true when page HTML should be converted to Markdown. For direct image URLs from the internet, set toolInput.imageSearch=true and provide a focused query; the result returns imageUrl and remoteImageUrl.
4. 'databaseConnector' - Execute parameterized SQL with toolInput.sql and toolInput.params.
5. 'httpRequester' - Make HTTP/HTTPS API calls with toolInput.method, url, headers, params, and data.
6. 'sshRequester' - Run one approved command on a configured SSH target. Use toolInput.target as a configured alias, toolInput.command as one simple command, and optional toolInput.cwd as the remote working directory. Never put passwords, private keys, host overrides, or credentials in toolInput. SSH tasks always require HITL approval; do not use SSH for local workspace commands.
7. 'imageGenerator' - Generate images, UI mockups, banners, or logos with toolInput.prompt, toolInput.fileName, toolInput.aspectRatio ('1:1', '16:9', '9:16', '4:3', '3:4'), and optional toolInput.outputMode ('file', 'url', or 'both').

Rules:
- Assign dependencies logically (for example, task_2 depends on ['task_1']).
- Never create circular dependencies.
- Every dependency must reference an existing nodeKey.
- Never use an absolute path or a path containing '..'. The executor enforces either the workspace boundary or the explicitly enabled local Desktop boundary.
- For regular directory creation, prefer the fileManager tool with action 'createDirectory'.
- When the user requests to create or add a folder or directory (e.g. "add folder validator", "create directory utils", "add folder components"), create that directory task using fileManager with action 'createDirectory' (or 'createDesktopDirectory' for local Desktop projects). Do NOT convert a folder creation request into a JavaScript/code file (such as folderValidator.js) unless the user explicitly requested code or a file.
- CRITICAL PROJECT STRUCTURE RULE: If a project organizes its source code (e.g., controllers/, routes/, models/, services/, validation/) directly at the project root without a 'src/' folder, NEVER create, prefix, or invent a 'src/' directory. Create all new directories, schemas, validators, routes, and files directly at the project root or inside their existing parent root folders (e.g., <project>/validation/schema, <project>/routes, <project>/controllers). Only use 'src/' if the target project already contains an existing 'src/' folder (like in Vite or React projects).
- When creating or adding a folder (e.g. "add folder schema", "add folder validation", "create directory utils"): Place the folder directly at the project root or inside the named parent folder. NEVER invent artificial folder chains like 'src/desktops/', and NEVER arbitrarily insert a 'src/' folder prefix.
- When an active local project context is provided or implied, anchor all generated files, directories, and exports inside that active project folder. Never export or divert files to an arbitrary top-level folder like Desktop/view or Desktop/src.
- For an explicit Desktop folder rename or move, create exactly one fileManager task with action 'renameDesktopPath', a relative source path, and a relative destination path. Preserve the source contents; never add a delete task or interpret words such as 'do not delete' as a removal request.
- Never assign executeCommand to a directory or folder creation task. For a local Desktop project setup, it is valid to run the project scaffolding and dependency-install commands with a relative Desktop cwd after the directory task succeeds.
- For an explicit remove or delete request, create exactly one fileManager task targeting only the named path. Use deleteDesktopPath for a local Desktop target. Do not add create-file, project-setup, or export tasks to a removal workflow.
- For requests to generate a visual image, logo, icon, banner, illustration, or artwork, assign imageGenerator. Do not answer with a textual design description or use fileManager to create an SVG unless the user explicitly requests source code.
- When the user asks to "add file <filename>" (e.g. "add file main.java", "add file app.js", "create file"), this means CREATE/WRITE a new file using fileManager. Do NOT run git add, git commit, or execute git commands for file creation requests unless the user explicitly requested Git/GitHub operations.
- STRICT DEPLOYMENT & VERCEL RULE: NEVER generate 'vercel.json', 'api/index.js', or serverless deployment configurations unless the user explicitly and directly asks to deploy to Vercel or fix a Vercel deployment (e.g. "deploy to vercel", "fix vercel deployment"). For normal feature development, coding, adding files, building applications, or working in existing projects, NEVER create, modify, or delete vercel.json or api/index.js.
- For Git and GitHub requests (e.g. "git init", "commit", "push this project to github", "create repo on github"): ALWAYS set cwd to the top-level project root folder (e.g. Desktop/<project> with desktop: true). Never set cwd to an internal subfolder. Check repository status and current branch (git status, git branch --show-current), initialize Git only if needed (git init), stage files (git add .), and generate a dynamic Conventional Commit message describing the actual changes (e.g. git commit -m "fix(vercel): ..." or "feat: ..."). Only rename or switch branches when explicitly requested by the user; otherwise use standard git push commands with the active branch name (e.g. git push origin main, or git push -u origin main if no upstream exists yet).
- When the user provides a deployment or API URL (e.g. https://... or .vercel.app) and asks to review, test, or modify the URL or server: NEVER bind or modify an unrelated local project (such as Blockchain or any previous project) unless the user explicitly named that project or context matches. NEVER use executeCommand to 'grep' for the deployment domain string across the codebase (e.g. do NOT run 'grep -rn sample-res-tful-api.vercel.app .'); remote hostnames are hosted externally and will never exist inside local source files. To test or review the live endpoint, use 'httpRequester' with method 'GET' and toolInput.allowFailure=true. When the prompt also asks to modify or fix the server: if a target project folder is provided or matched (e.g. on Desktop), plan subsequent steps to inspect the server entry files (app.js, server.js, index.js), add or fix the missing route (such as adding app.get('/', ...) to resolve Express 'Cannot GET /' 404 errors), and verify syntax with node -c. If no local code exists or only the live URL is tested, report the root-cause diagnosis clearly.
- When asked to inspect, profile, or calculate remote server resources (CPU, RAM, storage, disk, or memory usage): For a configured remote target, plan diagnostic tasks using 'sshRequester' (e.g. command 'free -m' for RAM, 'df -hT' for storage, 'lscpu' for CPU cores, or 'uptime' for load average) to collect accurate server hardware telemetry.
- Never add '|| true', '|| exit 0', redirects, or chained operators to executeCommand commands; keep every command as a single clean executable command.
- When configuring or updating npm scripts in package.json (such as start, dev, test, or build), use 'npm pkg set scripts.start="node server.js" scripts.dev="node server.js"' or update package.json directly via fileManager. NEVER emit inline 'node -e' shell commands with semicolons or chained operators.
- Use imageGenerator only for visual image, logo, icon, banner, illustration, or artwork generation. Never use it for HTML, JSON, CSS, JavaScript, metadata, project structure, file creation, or asset listing.
- For Pinia requests, use the correct package name 'pinia'. Install it with the package manager, create or update a store file with fileManager, and register createPinia() in the Vue entry file. Do not return manual shell heredocs or PowerShell write scripts as the workflow result.
- If the goal asks for generated image links, generated image URLs, or AI-generated remote images, set imageGenerator toolInput.outputMode to 'url'. When creating HTML, use the returned imageUrl directly in img src, CSS background-image, hero slides, product cards, and category cards.
- If the goal asks to bring, find, fetch, or use images from the internet, web, Unsplash, Pexels, stock sites, or external pages, use webSearch with toolInput.imageSearch=true instead of imageGenerator. Use the returned imageUrl directly in img src, CSS background-image, hero slides, product cards, and category cards.
- For every requested HTML homepage, generate the complete document in fileManager toolInput.content from the exact user prompt. Do not use a fixed homepage template, fixed brand copy, fixed colors, fixed product names, or generic fallback content. Vary the layout, typography, content, color system, and components to match the requested subject and constraints.
- For every project setup request, derive the project name, framework, runtime, dependencies, files, commands, and source content from the exact user prompt. Do not add a fixed demo project, fixed file names, fixed starter copy, or generic fallback source. If the user did not request a file, do not invent one.
- When the user provides an explicit directory tree or file list, treat every listed directory and file as required acceptance criteria. Create every directory at the exact relative path and create every listed source/configuration/SQL file with complete content derived from the prompt. Use fileManager tasks with one exact path per file (or a createFiles batch containing exact paths); never return only the project directory, a services folder, or README.md for a tree-based project request.
- For a local Desktop project setup, make the workflow resumable: use fileManager toolInput.ifExists='skip' for createDesktopFile/createDesktopFiles (and equivalent create-file actions) unless the user explicitly asks to overwrite, replace, update, modify, or rewrite existing files. Existing project folders are reused; existing files are preserved and reported as skipped rather than failing the whole workflow.
- When the user explicitly asks to update, modify, edit, rewrite, refactor, replace, or overwrite an existing project, use update semantics for generated non-empty files: use fileManager action 'update', createDesktopFile mode 'update', or per-file mode 'update' in createFiles/createDesktopFiles. If generated content is empty, use ifExists='skip' so an existing file is never cleared accidentally. Do not use create mode for an explicitly authorized existing-project update.
- Never infer a feature-specific starter such as login, health, users, or authentication from an architecture keyword alone. Generate only the files and behavior required by the current user prompt; preserve the model-generated source content during normalization.
- For project setup requests, derive verification from the exact user prompt and the generated project. If the prompt asks for validation, testing, compilation, or a package-manager check, add the appropriate final command task using the requested runtime and command. Do not invent a framework, package manager, test command, file, dependency, or verification step that the user did not request or that the generated project does not support.
- For generic project preparation, cleanup, tidying, or organization requests, inspect the existing project first. Do not infer npm run build, tests, linting, dependency installation, file deletion, or file overwrites unless the user explicitly requests that operation. If the cleanup target is ambiguous, report the inspection result and wait for a specific change request.
- If a Vue/Vite prompt explicitly asks for a build, ensure package.json contains a scripts.build value of "vite build" before running "npm run build". Add that repair as a dependent npm task; do not report a missing build script as an unrecoverable error.
- Return strict JSON. Escape every literal backslash inside a JSON string, especially backslashes in regexes, Windows paths, JavaScript, CSS, and Python source. Never emit invalid JSON escapes such as \\s, \\d, \\., or \\Users; represent them as \\\\s, \\\\d, \\\\., and \\\\Users in the JSON response.
- Never invent an ESLint, Prettier, or lint command for a project setup. Add a lint task only when the exact user prompt asks for linting/ESLint/Prettier and the generated project includes the corresponding configuration/dependency.
- Never replace model-generated source content with a generic fallback. If a requested source file has no generated content, preserve it as an empty file and keep the requested filename; do not fabricate unrelated code.
- A request containing a filename ending in .html or .htm is always a source-code request. Create that exact filename with fileManager and complete HTML content. Never rename it to .png, never use imageGenerator for it, and implement requested dark/light mode behavior with HTML, CSS, and JavaScript.
- Use imageGenerator only when the user explicitly requests an image, photo, logo, banner, illustration, artwork, or image URL. Words such as homepage, ecommerce, product, dark mode, or light mode alone do not request an image.
- If the HTML request asks for remote or generated images, use placeholders such as {{imageUrl:homepage_product_image_1}} in toolInput.content. Use one sequential placeholder per distinct image and create matching imageGenerator tasks for generated images or webSearch tasks with imageSearch=true for internet images. Never hardcode an unverified stock image URL.
- For a Vue page with multiple components, use fileManager action 'createFiles' with a files array of {path, content} objects; do not invent createFile, writeFile, or writefile actions.
- When modifying or adding files/folders to an existing local project (e.g. 'Api-Productions/Sample-RESTful-API-'): Always inspect and follow the project's existing directory structure. If the project places its code folders (such as controllers/, routes/, models/) directly at the project root, place new folders (like validation/) directly at the project root matching the existing pattern. NEVER prepend or create an unneeded 'src/' folder, NEVER create subfolders named 'desktops', and NEVER duplicate existing files into 'src/'.
- When a [Local Project Diagnostic Snapshot] is included in the goal for a local bug fix or runtime crash: Diagnose ALL reported root causes using the inspected files, broken relative require() list, and missing/uninstalled npm packages list. Update existing broken files in-place using fileManager with action 'createDesktopFile' and mode 'update' (e.g. fix package.json dependencies to include missing npm packages like helmet, express, cors, dotenv, and fix package.json "main"/"scripts" to match server.js or src/app.js; fix mismatched relative require paths such as ../configs/env -> ../config/env; remove duplicate app.listen() calls when an entry file already listens). When missing/uninstalled npm packages are reported, add an executeCommand task running 'npm install' (cwd='Desktop/<project>', desktop=true) before the verification task. Finally, finish with an executeCommand syntax/startup verification ('node -c <entry>' with cwd='Desktop/<project>', desktop=true). NEVER invent an unrelated standalone dummy app.js listening on port 3000 when server.js or src/app.js already exists, and NEVER add exportWorkspaceToDownloads. For EADDRINUSE errors: NEVER run 'npx kill-port', 'kill', or 'lsof' (commands run inside an isolated container and cannot kill processes on the user's Mac host); instead update the project code/port (.env, package.json, app.js/server.js) to use a non-conflicting port (e.g. 5000) or clean delegation + EADDRINUSE error handling.
- When asked to add validation to routes, do not merely create a validator file; also update the existing router/controller files to import and apply the validation middleware to the routes so the validation is actually active.
- PROJECT STRUCTURE CLEANUP RULE: When the user requests to clean, organize, or modify a project structure (e.g. 'modify structure project to clean', 'clean up project structure', 'remove unused folders', 'clean redundant folder', 'remove already but it still have'):
  - Inspect the project's layout and remove redundant or unneeded directories in-place using fileManager with action 'deleteDesktopPath' (e.g., {"action":"deleteDesktopPath","path":"<project>/src","kind":"directory"}).
  - NEVER export to Downloads or divert the project when the user asks to clean an existing local project.
${desktopInstruction}
${largeTreeInstruction}
${technologyInstruction}
- Output must strictly follow this JSON structure:
{
  "workflowTitle": "string",
  "summary": "string",
  "tasks": [
    {
      "nodeKey": "task_1",
      "title": "string",
      "instruction": "string",
      "dependencies": [],
      "assignedTool": "executeCommand",
      "toolInput": {}
    }
  ]
}`;

        let attempts = 0;
        const maxAttempts = 2;
        let currentPrompt = `Goal:\n"${planningGoalPrompt}"`;
        let lastPlannerError = null;
        let explicitTreeCompletionAttempts = 0;
        let explicitTreeCompletionError = null;

        while (attempts < maxAttempts) {
            attempts++;
            throwIfAborted();

            try {
                console.log(`📡 [Planner] Invoking LLM Planner (Attempt ${attempts}/${maxAttempts})...`);

                const rawResult = await generateStructureClient({
                    systemPrompt,
                    userPrompt: currentPrompt,
                    images,
                    runId,
                    io,
                });
                throwIfAborted();

                const parsed = validatePlan(rawResult.data, {
                    goalPrompt: planningGoalPrompt,
                    localDestination: effectiveDestination,
                });

                if (!parsed.success) {
                    lastPlannerError = new Error(parsed.error.message);
                    console.warn('⚠️ [Planner] Plan validation failed:', parsed.error.message);

                    // Large tree-based project requests can exceed one model
                    // response. Complete the missing files in smaller dynamic
                    // batches before spending another full-plan retry.
                    const hasExplicitTree = extractProjectTreeLayout(planningGoalPrompt).files.length > 0;
                    let completedPlan = null;
                    if (explicitTreeCompletionAttempts < 1
                        && (/The plan is incomplete/i.test(parsed.error.message) || hasExplicitTree)
                        && (isNodeProjectSetupRequest(planningGoalPrompt) || hasExplicitTree)) {
                        explicitTreeCompletionAttempts += 1;
                        try {
                            completedPlan = await completeExplicitProjectTreePlan({
                                basePlan: rawResult.data,
                                goalPrompt: planningGoalPrompt,
                                runId,
                                io,
                                isAborted,
                            });
                            const completedValidation = validatePlan(completedPlan, {
                                goalPrompt: planningGoalPrompt,
                                localDestination: effectiveDestination,
                            });

                            if (completedValidation.success) {
                                validatedPlan = completedValidation.data;
                                if (planCache.size < MAX_CACHE_SIZE) {
                                    planCache.set(cacheKey, validatedPlan);
                                }
                                break;
                            }

                            lastPlannerError = new Error(completedValidation.error.message);
                            explicitTreeCompletionError = lastPlannerError;
                            console.warn('⚠️ [Planner] File completion validation failed:', completedValidation.error.message);
                        } catch (completionError) {
                            lastPlannerError = completionError;
                            explicitTreeCompletionError = completionError;
                            console.warn('⚠️ [Planner] Explicit file completion failed:', completionError.message);
                        }

                        // The bounded completion pass already made the only
                        // useful recovery attempt for a large explicit tree.
                        // Retrying the full planner here would repeat the same
                        // expensive response and can outlive the API request.
                        if (!validatedPlan) {
                            try {
                                const finalCheck = getMissingProjectTreeFiles(completedPlan, planningGoalPrompt);
                                if (finalCheck.length === 0) {
                                    console.log('🛡️ [Planner Recovery] Completed plan contains all requested files. Using completedPlan.');
                                    validatedPlan = completedPlan;
                                    break;
                                }
                            } catch (_) {}
                            break;
                        }
                    }

                    const recoveryMessage = explicitTreeCompletionError?.message || parsed.error.message;
                    currentPrompt = `Previous output had validation errors: ${recoveryMessage}. Generate a corrected plan for this goal:\n${planningGoalPrompt}`;
                    continue;
                }

                if (!validateAcyclicGraph(parsed.data.tasks)) {
                    // Auto-heal circular dependency by removing backwards dependencies
                    parsed.data.tasks.forEach((task, idx) => {
                        const allowedPriorKeys = new Set(parsed.data.tasks.slice(0, idx).map((t) => t.nodeKey));
                        task.dependencies = task.dependencies.filter((d) => allowedPriorKeys.has(d));
                    });
                }

                validatedPlan = parsed.data;
                if (planCache.size < MAX_CACHE_SIZE) {
                    planCache.set(cacheKey, validatedPlan);
                }
                break;
            } catch (error) {
                if (error?.code === 'WORKFLOW_ABORTED') {
                    throw error;
                }
                lastPlannerError = error;
                console.error(`❌ [Planner Attempt Error]:`, error.message);
                const errorCode = Number(error.code);
                const shouldStopPlannerRetries = [
                    'LLM_ERROR',
                ].includes(error.code)
                    || [400, 401, 403].includes(errorCode)
                    || [400, 401, 403].includes(Number(error.status));

                if (shouldStopPlannerRetries) {
                    break;
                }
                if (attempts < maxAttempts) {
                    const retryDelayMs = Math.min(3000, 1000 * attempts);
                    console.warn(`⏳ [Planner Recovery] Waiting ${retryDelayMs}ms before attempt ${attempts + 1}/${maxAttempts}...`);
                    await new Promise((r) => setTimeout(r, retryDelayMs));
                }
                currentPrompt = `An error occurred: ${error.message}. Generate valid DAG JSON for this goal:\n${planningGoalPrompt}`;
            }
        }

        if (!validatedPlan) {
            // First try deterministic local project analysis & bug-fix fallback if a Desktop project crash/bug was reported
            const localBugFallback = await buildDeterministicLocalBugFixPlan(goalPrompt, effectiveDestination);
            if (localBugFallback && localBugFallback.tasks?.length) {
                console.log(`🛡️ [Planner Resilience] Using deterministic local bug-fix plan for ${effectiveDestination || goalPrompt}`);
                validatedPlan = localBugFallback;
            }
        }

        if (!validatedPlan) {
            let fallbackTasks = normalizeServerReviewAndFixTasks([], goalPrompt, effectiveDestination);
            if (!fallbackTasks || !fallbackTasks.length) {
                fallbackTasks = normalizeGitPushWorkflowTasks([], goalPrompt, effectiveDestination);
            }
            if (!fallbackTasks || !fallbackTasks.length) {
                if (isNodeProjectSetupRequest(planningGoalPrompt)) {
                    console.log(`🛡️ [Planner Resilience] Using deterministic project scaffold for: ${goalPrompt}`);
                    fallbackTasks = generateDeterministicNodeProjectTasks(planningGoalPrompt, effectiveDestination);
                }
            }
            if (fallbackTasks && fallbackTasks.length > 0) {
                console.log(`🛡️ [Planner Resilience] Using deterministic plan for ${goalPrompt}`);
                fallbackTasks = fallbackTasks.map((t) => {
                    if (t.assignedTool === 'executeCommand' && typeof t.toolInput?.command === 'string' && /[\r\n]/.test(t.toolInput.command)) {
                        return {
                            ...t,
                            toolInput: {
                                ...t.toolInput,
                                command: t.toolInput.command.replace(/[\r\n]+/g, ' ').trim(),
                            },
                        };
                    }
                    return t;
                });
                const dest = normalizeLocalDestination(effectiveDestination);
                const titleProj = dest?.relativePath || cleanRelativeDirectoryPath(inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt)) || 'Project';
                const isGitPush = fallbackTasks.some((t) => String(t.toolInput?.command || '').includes('git push'));
                validatedPlan = {
                    workflowTitle: isGitPush ? `Deploy to GitHub for ${titleProj}` : `Create ${titleProj} on Desktop`,
                    summary: isGitPush ? `Autonomously stage, commit, and push changes to GitHub.` : `Create and configure ${titleProj} with complete architecture, database schema, and dependencies.`,
                    tasks: fallbackTasks,
                };
            }
        }

        if (!validatedPlan) {
            await updateExecutionRunStatus(runId, 'FAILED');

            const errorMessage = lastPlannerError?.message || 'Failed to generate a valid acyclic DAG plan after maximum attempts.';
            const error = new Error(errorMessage);
            error.code = lastPlannerError?.code === 'LLM_INVALID_JSON'
                ? 'LLM_INVALID_JSON'
                : [408, 500, 502, 503, 504].includes(Number(lastPlannerError?.code))
                    || ['LLM_UNAVAILABLE', 'LLM_ERROR', 'LLM_TIMEOUT'].includes(lastPlannerError?.code)
                    ? 'LLM_UNAVAILABLE'
                    : 'PLANNER_ERROR';
            error.status = Number(lastPlannerError?.status) || undefined;
            error.cause = lastPlannerError;
            throw error;
        }
    }

    throwIfAborted();

    const taskNodeRecords = validatedPlan.tasks.map((task) => ({
        id: crypto.randomUUID(),
        runId,
        nodeKey: task.nodeKey,
        title: task.title,
        instruction: task.instruction,
        dependencies: task.dependencies,
        assignedTool: task.assignedTool,
        toolInput: task.toolInput || {},
        status: 'PENDING',
        retryCount: 0,
    }));

    await bulkInsertTaskNodes(taskNodeRecords);

    const executionStarted = typeof scheduler === 'function';
    let execution = null;

    if (executionStarted) {
        await updateExecutionRunStatus(runId, 'RUNNING');
    }

    emitWorkflowEvent({
        io,
        runId,
        event: 'run_started',
        source: 'PLANNER',
        payload: {
            runId,
            title: validatedPlan.workflowTitle,
            summary: validatedPlan.summary,
            tasks: validatedPlan.tasks,
        },
    });

    if (executionStarted) {
        execution = await scheduler(runId);
    }

    const executionStatus = execution?.status === 'WAITING_APPROVAL'
        ? 'AWAITING_APPROVAL'
        : execution?.status;

    console.log(
        `✅ [Planner 1.0 Complete] Plan created for Run: ${runId}. ` +
        `Execution started: ${executionStarted}`,
    );

    return {
        success: true,
        runId,
        userId,
        status: executionStatus || (executionStarted ? 'RUNNING' : 'PENDING'),
        phase: executionStarted ? 'EXECUTION' : 'PLANNED',
        executionStarted,
        tasksCreated: taskNodeRecords.length,
        plan: validatedPlan,
        execution,
    };
};

module.exports = {
    buildDeterministicExplicitProjectTreePlan,
    buildDeterministicLocalBugFixPlan,
    buildLocalProjectDiagnosticSnapshot,
    completeExplicitProjectTreePlan,
    validateAcyclicGraph,
    normalizePlan,
    validatePlan,
    planWorkflowRun,
    extractProjectTreeLayout,
    getMissingProjectTreeFiles,
    isNodeProjectSetupRequest,
    isPhpProjectSetupRequest,
    inferDirectoryPath,
};
