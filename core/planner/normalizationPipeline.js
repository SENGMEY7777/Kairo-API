'use strict';

/**
 * Applies planner normalizers in one documented order. The individual rules
 * stay isolated in planner modules, while this file owns their sequencing and
 * makes the order easy to test and review.
 */
const sanitizeCommandTasks = (tasks) => (Array.isArray(tasks) ? tasks : []).map((task) => {
    if (
        task?.assignedTool === 'executeCommand'
        && typeof task.toolInput?.command === 'string'
        && /[\r\n]/.test(task.toolInput.command)
    ) {
        return {
            ...task,
            toolInput: {
                ...task.toolInput,
                command: task.toolInput.command.replace(/[\r\n]+/g, ' ').trim(),
            },
        };
    }
    return task;
});

const runPlannerNormalizationPipeline = ({
    tasks,
    goalPrompt,
    localDestination,
    normalizers,
}) => {
    const {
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

    let normalizedTasks = normalizeRenamePlan(tasks, goalPrompt);
    normalizedTasks = normalizeRemovalPlan(normalizedTasks, goalPrompt, localDestination);
    normalizedTasks = normalizePackageJsonScriptTasks(normalizedTasks);
    normalizedTasks = normalizeChainedCommandTasks(normalizedTasks);
    normalizedTasks = normalizePromptVerificationTasks(normalizedTasks, goalPrompt);
    normalizedTasks = normalizeProjectPreparationTasks(normalizedTasks, goalPrompt);
    normalizedTasks = normalizeDesktopFileTasks(normalizedTasks, goalPrompt);
    normalizedTasks = ensureDesktopIndexTask(normalizedTasks, goalPrompt);
    normalizedTasks = ensureHomepageImageTasks(normalizedTasks, goalPrompt);
    normalizedTasks = ensureHomepageContent(normalizedTasks, goalPrompt);
    normalizedTasks = ensureDesktopPromptFileTasks(normalizedTasks, goalPrompt);
    normalizedTasks = normalizeLocalExportTasks(normalizedTasks, goalPrompt);
    normalizedTasks = ensureVueDesktopProjectTasks(normalizedTasks, goalPrompt);
    normalizedTasks = ensureNodeDesktopProjectTasks(normalizedTasks, goalPrompt);
    normalizedTasks = ensureExplicitProjectTreeDirectories(normalizedTasks, goalPrompt);
    normalizedTasks = ensurePiniaDesktopProjectTasks(normalizedTasks, goalPrompt);
    normalizedTasks = normalizeLocalExportTasks(normalizedTasks, goalPrompt);
    normalizedTasks = normalizeDesktopAssetTasks(normalizedTasks, goalPrompt);
    normalizedTasks = normalizeImageTasks(normalizedTasks, goalPrompt);
    normalizedTasks = ensureRequestedHtmlTask(normalizedTasks, goalPrompt);
    normalizedTasks = ensureVueEntryPointTask(normalizedTasks, goalPrompt);
    normalizedTasks = ensureVueBuildToolingTasks(normalizedTasks, goalPrompt);
    normalizedTasks = normalizeIdempotentDesktopSetupTasks(normalizedTasks, goalPrompt);
    normalizedTasks = normalizeExistingProjectUpdateTasks(normalizedTasks, goalPrompt);
    normalizedTasks = ensureRequestedArchitectureDirectories(normalizedTasks, goalPrompt);
    normalizedTasks = appendDesktopExportTask(normalizedTasks, goalPrompt, localDestination);
    normalizedTasks = appendDownloadsExportTask(normalizedTasks, goalPrompt);
    normalizedTasks = normalizeStructureCleanupTasks(normalizedTasks, goalPrompt, localDestination);
    normalizedTasks = normalizeServerReviewAndFixTasks(normalizedTasks, goalPrompt, localDestination);
    normalizedTasks = normalizeGitPushWorkflowTasks(normalizedTasks, goalPrompt, localDestination);
    normalizedTasks = normalizeGitCommitTasks(normalizedTasks, goalPrompt);
    normalizedTasks = normalizeGitBranchTasks(normalizedTasks, goalPrompt);
    normalizedTasks = normalizePackageJsonScriptTasks(normalizedTasks);
    normalizedTasks = normalizeChainedCommandTasks(normalizedTasks);
    normalizedTasks = ensureHomepageImageTasks(normalizedTasks, goalPrompt);
    normalizedTasks = normalizeImageTasks(normalizedTasks, goalPrompt);
    normalizedTasks = synchronizeDynamicImageDependencies(normalizedTasks);

    return sanitizeCommandTasks(normalizedTasks);
};

module.exports = {runPlannerNormalizationPipeline};
