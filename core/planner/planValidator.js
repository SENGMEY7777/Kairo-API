'use strict';

/** Keeps schema validation separate from normalization and execution orchestration. */
const createPlanValidator = ({
    dagPlanSchema,
    normalizePlan,
    getMissingProjectTreeFiles,
    validateTechnologyStack = () => null,
}) => {
    const validatePlan = (rawPlan, options = {}) => {
        const normalized = normalizePlan(rawPlan, options);
    
        const schemaResult = dagPlanSchema.validate(normalized, {
            abortEarly: false,
            allowUnknown: true,
            convert: true,
        });
    
        if (schemaResult.error) {
            return {
                success: false,
                error: {
                    message: schemaResult.error.details
                        .map((detail) => detail.message.replace(/"/g, ''))
                        .join(', '),
                },
            };
        }
    
        const plan = schemaResult.value;
    
        if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
            return {
                success: false,
                error: {
                    message: 'The plan must be an object',
                },
            };
        }
    
        if (!Array.isArray(plan.tasks) || plan.tasks.length === 0) {
            return {
                success: false,
                error: {
                    message: 'tasks must be a non-empty array',
                },
            };
        }

        const stackError = validateTechnologyStack(plan, options.goalPrompt || '');
        if (stackError) {
            return {
                success: false,
                error: {
                    message: stackError,
                },
            };
        }
    
        const missingProjectFiles = getMissingProjectTreeFiles(plan, options.goalPrompt || '');
        if (missingProjectFiles.length > 0) {
            const listedFiles = missingProjectFiles.slice(0, 20).join(', ');
            const suffix = missingProjectFiles.length > 20
                ? `, and ${missingProjectFiles.length - 20} more`
                : '';
    
            return {
                success: false,
                error: {
                    message: `The plan is incomplete. Include every file from the user's explicit project tree with complete file content. Missing: ${listedFiles}${suffix}`,
                },
            };
        }
    
        const writesIntoNodeModules = plan.tasks.some((t) => {
            if (String(t.assignedTool || '').toLowerCase() !== 'filemanager') return false;
            const action = String(t.toolInput?.action || '').toLowerCase();
            if (['read', 'list', 'search', 'get', 'listdesktopdirectory'].includes(action)) return false;
            const paths = [];
            if (t.toolInput?.path) paths.push(String(t.toolInput.path));
            if (Array.isArray(t.toolInput?.files)) {
                t.toolInput.files.forEach((f) => {
                    if (typeof f === 'string') paths.push(f);
                    else if (f?.path || f?.fileName) paths.push(String(f.path || f.fileName));
                });
            }
            return paths.some((p) => /(?:^|[\\/])node_modules(?:[\\/]|$)/i.test(p));
        });
        if (writesIntoNodeModules) {
            return {
                success: false,
                error: {
                    message: 'Never write or modify files inside node_modules/. Target the actual project source files at the project root (for example POS/app.js or POS/.env).',
                },
            };
        }
    
        const goalText = String(options.goalPrompt || '');
        if (/\b(?:EADDRINUSE|address\s+already\s+in\s+use)\b/i.test(goalText)) {
            const hasKillPortOnly = plan.tasks.some((t) => (
                t.assignedTool === 'executeCommand'
                && /\b(?:kill-port|pkill|killall|lsof\b|fuser\b|\bkill\s+-)\b/i.test(String(t.toolInput?.command || ''))
            ));
            const hasCodeFix = plan.tasks.some((t) => t.assignedTool === 'fileManager' && ['create', 'update', 'write', 'createdesktopfile', 'createdesktopfiles', 'updatedesktopfile', 'writedesktopfile'].includes(String(t.toolInput?.action || '').toLowerCase()));
            if (hasKillPortOnly || !hasCodeFix) {
                return {
                    success: false,
                    error: {
                        message: 'Do not use kill-port or host process-kill commands to fix EADDRINUSE: commands run inside an isolated container and cannot free ports on the user Mac host. Fix the project source files in-place using fileManager (update .env to a non-conflicting port like 5001, preserve all existing routes/middleware in app.js/server.js while adding recursive EADDRINUSE port fallback, and fix any broken relative require imports from the diagnostic snapshot).',
                    },
                };
            }
        }
    
        return {
            success: true,
            data: plan,
        };
    };

    return {validatePlan};
};

module.exports = {createPlanValidator};
