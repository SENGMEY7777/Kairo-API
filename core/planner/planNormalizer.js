'use strict';

const {runPlannerNormalizationPipeline} = require('./normalizationPipeline');

/**
 * Owns the planner's normalization contract. Rules are injected by the
 * engine so this module remains independent from the large planner runtime.
 */
const createPlanNormalizer = ({TOOL_MAP, normalizeDirectoryTask, normalizers}) => {
    const {
        isRenameRequest,
        extractRenamePaths,
        isRemovalRequest,
        extractRemovalTarget,
        isExplicitDesktopWriteRequest,
        isExplicitExistingProjectUpdateRequest,
        cleanRelativeDirectoryPath,
        isDesktopDirectoryTask,
        inferDirectoryPath,
        extractDesktopFileNames,
        extractHomepageTopic,
        normalizeRenamePlan,
        normalizeRemovalPlan,
        normalizePackageJsonScriptTasks,
        normalizeChainedCommandTasks,
        normalizePromptVerificationTasks,
        normalizeProjectPreparationTasks,
        normalizeDesktopFileTasks,
        ensureDesktopIndexTask,
        ensureHomepageImageTasks,
        ensureHomepageContent,
        ensureDesktopPromptFileTasks,
        normalizeLocalExportTasks,
        ensureVueDesktopProjectTasks,
        ensureNodeDesktopProjectTasks,
        ensureExplicitProjectTreeDirectories,
        ensurePiniaDesktopProjectTasks,
        normalizeDesktopAssetTasks,
        normalizeImageTasks,
        ensureRequestedHtmlTask,
        ensureVueEntryPointTask,
        ensureVueBuildToolingTasks,
        normalizeIdempotentDesktopSetupTasks,
        normalizeExistingProjectUpdateTasks,
        ensureRequestedArchitectureDirectories,
        appendDesktopExportTask,
        appendDownloadsExportTask,
        normalizeStructureCleanupTasks,
        normalizeServerReviewAndFixTasks,
        normalizeGitPushWorkflowTasks,
        normalizeGitCommitTasks,
        normalizeGitBranchTasks,
        synchronizeDynamicImageDependencies,
    } = normalizers;

    const clampPlannerText = (value, maxLength, fallback) => {
        const text = String(value ?? '').trim();
        let clamped = text.slice(0, maxLength);
        const lastCodeUnit = clamped.charCodeAt(clamped.length - 1);
        if (lastCodeUnit >= 0xD800 && lastCodeUnit <= 0xDBFF) {
            clamped = clamped.slice(0, -1);
        }
        clamped = clamped.trim();
        return clamped || fallback;
    };
    
    const normalizePlan = (rawPlan, {goalPrompt = '', localDestination = ''} = {}) => {
        if (!rawPlan || typeof rawPlan !== 'object') return rawPlan;
    
        const normalizedGoal = String(goalPrompt || '').replace(/\s+/g, ' ').trim();
        let initialTasks = Array.isArray(rawPlan.tasks) ? [...rawPlan.tasks] : [];
        if (!initialTasks.length && Array.isArray(rawPlan.files)) {
            initialTasks = rawPlan.files.map((file, idx) => ({
                nodeKey: `file_task_${idx + 1}`,
                title: `Create ${file?.path || file?.fileName || file?.name || `file_${idx + 1}`}`,
                instruction: `Create ${file?.path || file?.fileName || file?.name} with complete implementation.`,
                dependencies: [],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopFile',
                    mode: 'create',
                    path: file?.path || file?.fileName || file?.name,
                    content: file?.content || file?.code || file?.body || '',
                },
            }));
        } else if (!initialTasks.length && Array.isArray(rawPlan.steps)) {
            initialTasks = rawPlan.steps.map((step, idx) => ({
                nodeKey: String(step?.nodeKey || step?.id || `task_${idx + 1}`),
                title: String(step?.title || step?.name || `Task ${idx + 1}`),
                instruction: String(step?.instruction || step?.description || step?.title || ''),
                dependencies: Array.isArray(step?.dependencies) ? step.dependencies : [],
                assignedTool: String(step?.assignedTool || step?.tool || 'executeCommand'),
                toolInput: step?.toolInput || step?.input || {},
            }));
        }
    
        const plan = {
            workflowTitle: String(rawPlan.workflowTitle || rawPlan.title || rawPlan.project_name || 'Workflow Plan').trim(),
            summary: String(
                rawPlan.summary
                || rawPlan.description
                || rawPlan.task
                || (normalizedGoal ? `Plan for: ${normalizedGoal}` : 'Execution plan'),
            ).trim(),
            tasks: initialTasks,
        };
    
        if (Array.isArray(plan.tasks)) {
            const keyMap = new Map();
    
            // Pass 1: Normalize nodeKeys and assignedTool
            plan.tasks = plan.tasks.map((task, idx) => {
                const rawKey = String(task.nodeKey || task.id || `task_${idx + 1}`).trim();
                let cleanKey = rawKey.replace(/[^A-Za-z0-9_-]/g, '_').replace(/^_+/, 'task_') || `task_${idx + 1}`;
                if (!/^[A-Za-z]/.test(cleanKey)) {
                    cleanKey = `task_${cleanKey}`;
                }
                if (cleanKey.length > 55) {
                    cleanKey = `${cleanKey.slice(0, 48)}_${idx + 1}`;
                }
    
                keyMap.set(rawKey, cleanKey);
                keyMap.set(String(idx + 1), cleanKey);
                keyMap.set(`task ${idx + 1}`, cleanKey);
    
                const rawTool = String(task.assignedTool || 'executeCommand').trim();
                const normalizedTool = TOOL_MAP[rawTool.toLowerCase()] || rawTool.replace(/[^A-Za-z0-9_-]/g, '_') || 'executeCommand';
    
                return normalizeDirectoryTask({
                    nodeKey: cleanKey,
                    title: String(task.title || `Task ${idx + 1}`).trim(),
                    instruction: String(task.instruction || task.description || task.title || '').trim(),
                    dependencies: Array.isArray(task.dependencies) ? task.dependencies : [],
                    assignedTool: normalizedTool,
                    toolInput: (task.toolInput && typeof task.toolInput === 'object' && !Array.isArray(task.toolInput)) ? task.toolInput : {},
                }, goalPrompt);
            });
    
            // Pass 2: Map and filter dependencies to ensure valid references only
            const existingKeys = new Set(plan.tasks.map((t) => t.nodeKey));
            plan.tasks.forEach((task) => {
                task.dependencies = task.dependencies
                    .map((dep) => keyMap.get(String(dep).trim()) || String(dep).trim())
                    .filter((dep) => existingKeys.has(dep) && dep !== task.nodeKey);
                task.dependencies = [...new Set(task.dependencies)];
            });
    
            plan.tasks = runPlannerNormalizationPipeline({
                tasks: plan.tasks,
                goalPrompt,
                localDestination,
                normalizers: {
                    normalizeRenamePlan,
                    normalizeRemovalPlan,
                    normalizePackageJsonScriptTasks,
                    normalizeChainedCommandTasks,
                    normalizePromptVerificationTasks,
                    normalizeProjectPreparationTasks,
                    normalizeDesktopFileTasks,
                    ensureDesktopIndexTask,
                    ensureHomepageImageTasks,
                    ensureHomepageContent,
                    ensureDesktopPromptFileTasks,
                    normalizeLocalExportTasks,
                    ensureVueDesktopProjectTasks,
                    ensureNodeDesktopProjectTasks,
                    ensureExplicitProjectTreeDirectories,
                    ensurePiniaDesktopProjectTasks,
                    normalizeDesktopAssetTasks,
                    normalizeImageTasks,
                    ensureRequestedHtmlTask,
                    ensureVueEntryPointTask,
                    ensureVueBuildToolingTasks,
                    normalizeIdempotentDesktopSetupTasks,
                    normalizeExistingProjectUpdateTasks,
                    ensureRequestedArchitectureDirectories,
                    appendDesktopExportTask,
                    appendDownloadsExportTask,
                    normalizeStructureCleanupTasks,
                    normalizeServerReviewAndFixTasks,
                    normalizeGitPushWorkflowTasks,
                    normalizeGitCommitTasks,
                    normalizeGitBranchTasks,
                    synchronizeDynamicImageDependencies,
                },
            });
    
            if (isRenameRequest(goalPrompt) && plan.tasks.length === 1) {
                const renamePaths = extractRenamePaths(goalPrompt);
                if (renamePaths) {
                    plan.workflowTitle = `Rename Desktop/${renamePaths.sourcePath} to Desktop/${renamePaths.targetPath}`;
                    plan.summary = `Rename the Desktop folder ${renamePaths.sourcePath} to ${renamePaths.targetPath} without deleting or overwriting its contents.`;
                }
            } else if (isRemovalRequest(goalPrompt) && plan.tasks.length === 1) {
                const targetPath = extractRemovalTarget(goalPrompt);
                if (targetPath) {
                    plan.workflowTitle = `Remove ${targetPath}`;
                    plan.summary = `Remove only the requested target ${targetPath}.`;
                }
            }
    
            if (isExplicitDesktopWriteRequest(goalPrompt) && !isExplicitExistingProjectUpdateRequest(goalPrompt)) {
                const directoryPath = cleanRelativeDirectoryPath(
                    plan.tasks.find(isDesktopDirectoryTask)?.toolInput?.path
                        || inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt),
                );
                const requestedFiles = extractDesktopFileNames(goalPrompt);
                const homepageTopic = extractHomepageTopic(goalPrompt);
    
                if (directoryPath && requestedFiles.length) {
                    plan.workflowTitle = homepageTopic && requestedFiles.some((fileName) => /^index\.html?$/i.test(fileName))
                        ? `Create ${homepageTopic} homepage in Desktop/${directoryPath}`
                        : `Create ${requestedFiles.join(', ')} in Desktop/${directoryPath}`;
                    plan.summary = `Create ${requestedFiles.join(', ')} in the Desktop folder ${directoryPath} according to the user's request.`;
                } else if (directoryPath) {
                    plan.workflowTitle = `Create Desktop folder ${directoryPath}`;
                    plan.summary = `Create the Desktop folder ${directoryPath} according to the user's request.`;
                }
            }
        }
    
        // Keep planner-generated metadata within the same limits used by the
        // workflow and task database columns. LLMs can echo the entire user goal
        // into a title even though the plan schema requires a short label.
        return {
            workflowTitle: clampPlannerText(plan.workflowTitle, 255, 'Workflow Plan'),
            summary: clampPlannerText(plan.summary, 5000, 'Execution plan'),
            tasks: Array.isArray(plan.tasks)
                ? plan.tasks.map((task, index) => ({
                    nodeKey: task.nodeKey,
                    title: clampPlannerText(task.title, 255, `Task ${index + 1}`),
                    instruction: clampPlannerText(
                        task.instruction || task.description || task.title,
                        10000,
                        `Execute task ${index + 1}.`,
                    ),
                    dependencies: Array.isArray(task.dependencies) ? task.dependencies : [],
                    assignedTool: task.assignedTool || 'executeCommand',
                    toolInput: (task.toolInput && typeof task.toolInput === 'object' && !Array.isArray(task.toolInput)) ? task.toolInput : {},
                }))
                : [],
        };
    };

    return {normalizePlan};
};

module.exports = {createPlanNormalizer};
