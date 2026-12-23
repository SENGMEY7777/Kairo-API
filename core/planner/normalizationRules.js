'use strict';

const fsSync = require('fs');
const os = require('os');
const path = require('path');

/**
 * Planner policy and task-normalization rules.
 *
 * The rules are isolated from runtime orchestration and receive their
 * constants and recursive normalizePlan callback through this factory.
 */
const createPlannerRules = ({
    constants,
    generateDynamicProductionCode,
    normalizePlan: normalizePlanCallback,
    normalizeLocalDestination: normalizeLocalDestinationCallback,
}) => {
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
    } = constants;
    const normalizePlan = normalizePlanCallback;
    const normalizeLocalDestination = normalizeLocalDestinationCallback;

    const extractHomepageTopic = (goalPrompt) => {
        const text = String(goalPrompt || '').replace(/\s+/g, ' ').trim();
        const quotedMatch = text.match(
            /\b(?:about|focused on|centered on|featuring|showcasing|for)\s+["']([^"']+)["']/i,
        );
        const unquotedMatch = text.match(
            /\b(?:about|focused on|centered on|featuring|showcasing|for)\s+([^?.!,]+?)(?=\s+(?:have|has|with|display|displaying|show|showing|containing|including)\b|[?.!,]|$)/i,
        );
        const topic = (quotedMatch?.[1] || unquotedMatch?.[1] || '').trim();
    
        return topic
            .replace(/^(?:a|an|the)\s+/i, '')
            .replace(/\s+/g, ' ')
            .slice(0, 64)
            .trim();
    };
    
    const extractProductCount = (goalPrompt) => {
        const text = String(goalPrompt || '').replace(/\s+/g, ' ').trim();
        const match = text.match(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+products?\b/i);
        if (!match) return 0;
    
        const value = /^\d+$/.test(match[1])
            ? Number(match[1])
            : PRODUCT_COUNT_WORDS[match[1].toLowerCase()];
        return Math.min(Math.max(value || 0, 1), 10);
    };
    
    
    const isHtmlSourceRequest = (goalPrompt) => {
        const text = String(goalPrompt || '');
        return /\b(?:html?|homepage|web\s*page|website|landing\s+page)\b/i.test(text)
            && /\b(?:create|generate|build|make|add|insert|write|design|setup|set\s+up|update|modify|change|edit)\b/i.test(text);
    };
    
    const cleanRelativeDirectoryPath = (value) => {
        if (typeof value !== 'string') {
            return null;
        }
    
        let cleaned = value
            .trim()
            .replace(/^['"`]|['"`]$/g, '')
            .replace(/^[~\\/]*desktops?[\\/]+/i, '')
            .replace(/(?:^|[\\/])desktops[\\/]/gi, '/');
    
        // Strip any accidental instruction sentences appended from context
        cleaned = cleaned
            .split(/\.\s*Create or update/i)[0]
            .split(/\s*\[Follow-up/i)[0]
            .split(/\.\s*Do not choose/i)[0]
            .trim()
            .replace(/[.,;!?]+$/, '');
    
        if (
            !cleaned
            || cleaned.startsWith('~')
            || cleaned.startsWith('/')
            || /^[A-Za-z]:[\\/]/.test(cleaned)
            || cleaned.split(/[\\/]/).includes('..')
        ) {
            return null;
        }
    
        return cleaned;
    };
    
    const inferDirectoryPath = (task, toolInput, goalPrompt = '') => {
        const directPath = cleanRelativeDirectoryPath(toolInput.path);
    
        if (directPath) {
            return directPath;
        }
    
        const command = String(toolInput.command || '').trim();
        const mkdirMatch = command.match(/^mkdir(?:\s+(?:-p|--parents))?\s+(.+)$/i);
    
        if (mkdirMatch) {
            const commandArguments = mkdirMatch[1].match(/"[^"]*"|'[^']*'|\S+/g) || [];
    
            for (let index = commandArguments.length - 1; index >= 0; index -= 1) {
                const commandPath = cleanRelativeDirectoryPath(commandArguments[index]);
    
                if (commandPath) {
                    return commandPath;
                }
            }
        }
    
        const taskText = `${goalPrompt} ${task.title || ''} ${task.instruction || ''}`;
        const followUpContextMatch = taskText.match(
            /\[Follow-up execution context:\s*Target local folder is\s+"(?:Desktop|Downloads?)[\\/]([^"]+)"/i,
        );
        if (followUpContextMatch) {
            return cleanRelativeDirectoryPath(followUpContextMatch[1]);
        }
    
        const stripFileTail = (relPath) => {
            const sanitized = String(relPath || '')
                .replace(/:\d+(?::\d+)?\)*$/g, '')
                .replace(/[),;!?]+$/, '');
            const cleaned = cleanRelativeDirectoryPath(sanitized);
            if (!cleaned) return null;
            const segments = cleaned.split(/[\\/]/).filter(Boolean);
            // Strip node_modules or internal code folders so stack traces like
            // /Users/user/Desktop/POS/node_modules/express/lib/application.js:635:24
            // always resolve to the actual project root ("POS").
            const internalCutoffIdx = segments.findIndex((seg, idx) => (
                idx > 0
                && /^(?:node_modules|src|controllers?|routes?|models?|services?|middlewares?|configs?|config|utils?|helpers?|validators?|schemas?|database|migrations|seeders|tests?|public|dist|build)$/i.test(seg)
            ));
            if (internalCutoffIdx > 0) {
                return segments.slice(0, internalCutoffIdx).join('/');
            }
            if (segments.length >= 2 && /\.[A-Za-z0-9]{1,8}$/.test(segments[segments.length - 1])) {
                return segments.slice(0, -1).join('/');
            }
            return /\.[A-Za-z0-9]{1,8}$/.test(cleaned) ? null : cleaned;
        };
    
        const localDestinationMatch = taskText.match(LOCAL_DESTINATION_PATH_PATTERN);
    
        if (localDestinationMatch) {
            const dir = stripFileTail(localDestinationMatch[1]);
            if (dir) return dir;
        }
    
        const desktopPathMatch = taskText.match(DESKTOP_PATH_PATTERN);
        if (desktopPathMatch) {
            const dir = stripFileTail(desktopPathMatch[1]);
            if (dir) return dir;
        }
    
        const quotedName = taskText.match(
            /\b(?:directory|folder|project)\b[\s\S]{0,80}\b(?:named|called|name(?:\s+is)?(?:['’]s)?)\s*["']([^"']+)["']/i,
        );
    
        if (quotedName) {
            return cleanRelativeDirectoryPath(quotedName[1]);
        }
    
        const nameSuffix = taskText.match(
            /\b(?:directory|folder|project)\s+name(?:['’]s)?\s*[:=-]?\s*([A-Za-z0-9_-]+)/i,
        );
    
        if (nameSuffix) {
            return cleanRelativeDirectoryPath(nameSuffix[1]);
        }
    
        const desktopFolderName = taskText.match(
            /\b(?:desktop|downloads?)\b[\s\S]{0,40}\b(?:folder|directory|project)\b(?:\s+name(?:['’]s)?|\s+named|\s+called)?\s*[:=-]?\s*([A-Za-z0-9][A-Za-z0-9_-]*)/i,
        );
    
        if (desktopFolderName) {
            return cleanRelativeDirectoryPath(desktopFolderName[1]);
        }
    
        const plainName = taskText.match(
            /\b(?:directory|folder|project)\b[\s\S]{0,80}\b(?:named|called|name)\b(?:\s+is)?\s+([A-Za-z0-9_-]+)(?=\s+(?:on|in|inside|with|and|i\s+want)\b|[.,;!?]|$)/i,
        );
    
        return cleanRelativeDirectoryPath(plainName?.[1]);
    };
    
    const isDirectoryCreationTask = (task, toolInput) => {
        const action = String(toolInput.action || '').trim().toLowerCase();
        const command = String(toolInput.command || '').trim();
        const taskText = `${task.title || ''} ${task.instruction || ''}`;
    
        return DIRECTORY_ACTIONS.has(action)
            || /^mkdir(?:\s|$)/i.test(command)
            || /\b(?:create|make|add)\s+(?:a\s+)?(?:new\s+)?(?:directory|folder)\b/i.test(taskText)
            || /\b(?:directory|folder)\s+(?:named|called)\b/i.test(taskText);
    };
    
    const isExplicitDesktopWriteRequest = (value) => {
        const text = String(value || '');
        const hasWriteVerb = /\b(?:create|make|add|write|save|put|place|export|copy|fix|repair|debug|patch|update|modify|edit|refactor|replace|overwrite)\b/i.test(text);
        const hasDesktopTarget = /\bdesktop\b/i.test(text) || /\/Users\/[^\s/'"`]+\/Desktop\//i.test(text);
        const hasFileOrDirectoryTarget = /\b(?:file|files|folder|directory|project|bug|error|issue|app|server|route|endpoint|package\.json)\b/i.test(text);
    
        return LOCAL_DESKTOP_OUTPUT_ENABLED && hasWriteVerb && hasDesktopTarget && hasFileOrDirectoryTarget;
    };
    
    const isRenameRequest = (value) => {
        const text = String(value || '').replace(/\s+/g, ' ').trim();
    
        return /\b(?:rename|move|change)\b[\s\S]{0,100}\b(?:folder|directory|project)\b[\s\S]{0,80}\bfrom\b[\s\S]{1,80}\bto\b/i.test(text);
    };
    
    const isRemovalRequest = (value) => {
        const text = String(value || '');
        if (isRenameRequest(text)) {
            return false;
        }
    
        // Explicit project tree layout or creative project setup requests are not deletion requests
        if (/[├└│─]/.test(text)
            || /\b(?:explicit\s+project\s+tree|tree\s+layout)\b/i.test(text)
            || /\b(?:create|build|generate|setup|scaffold|develop|implement)\s+[\s\S]{0,60}?\b(?:project|api|system|app|application|server|backend)\b/i.test(text)) {
            return false;
        }
    
        // A negated instruction such as "do not overwrite or delete anything"
        // describes protection requirements, not a deletion request.
        const hasNegatedDestructiveWord = /\b(?:do\s+not|don't|dont|never|not)\b[\s\S]{0,32}\b(?:remove|delete|erase|destroy|overwrite)\b/i.test(text);
    
        // Strip out SQL constraints (ON DELETE CASCADE), CRUD specifications, and bug fixes
        const cleanedText = text
            .replace(/\bon\s+delete\s+(?:cascade|set\s+null|restrict|no\s+action)\b/gi, '')
            .replace(/\b(?:crud|delete\s+(?:endpoint|route|method|record|item|row|entry)|http\s+delete)\b/gi, '')
            .replace(/\b(?:remove|eliminate)\s+(?:bugs?|errors?|vulnerabilit(?:y|ies)|risks?)\b/gi, '');
    
        // Must have a removal verb in the cleaned text targeting a file/directory or as a direct command
        const hasExplicitRemovalTarget = /\b(?:remove|delete|erase|destroy|trash|drop|rm|strip)\b[\s\S]{0,40}\b(?:file|folder|directory|project|path|\.gitkeep)\b/i.test(cleanedText)
            || /^(?:please\s+)?(?:remove|delete|erase|destroy|clean\s*up|clear|strip|trash|drop)\b/i.test(cleanedText.trim());
    
        return !hasNegatedDestructiveWord
            && hasExplicitRemovalTarget
            && /\b(?:remove|delete|erase|destroy|clean\s*up|clear|strip)\b/i.test(cleanedText);
    };
    
    const getUserGoalText = (value) => String(value || '')
        .split(/\n\s*\[Follow-up execution context:/i, 1)[0]
        .replace(/\s+/g, ' ')
        .trim();
    
    const INVALID_REMOVAL_TARGETS = new Set([
        'already',
        'it',
        'them',
        'this',
        'that',
        'folder',
        'directory',
        'project',
        'file',
        'files',
        'all',
        'now',
        'please',
        'again',
        'here',
        'there',
    ]);
    
    const isStructureCleanupRequest = (value) => {
        const raw = String(value || '');
        // Project creation requests and explicit project trees (even when listing
        // HTTP DELETE endpoints alongside a src/ directory) are never cleanup tasks.
        if (
            /[├└│─]/.test(raw)
            || /\b(?:explicit\s+project\s+tree|tree\s+layout)\b/i.test(raw)
            || /\b(?:create|build|generate|setup|scaffold|develop|implement)\s+[\s\S]{0,60}?\b(?:project|api|system|app|application|server|backend)\b/i.test(raw)
        ) {
            return false;
        }
    
        // "Clean layered architecture" is an architecture quality adjective, not
        // a request to delete or reorganize an existing project structure.
        // Strip REST DELETE endpoint docs before inspecting removal keywords.
        const text = raw
            .replace(/\bclean\s+(?:layered\s+)?architecture\b/gi, '')
            .replace(/\b(?:GET|POST|PUT|PATCH|DELETE)\s+\/[^\s)]*/g, '')
            .replace(/\b(?:on\s+delete\s+(?:cascade|set\s+null|restrict|no\s+action)|delete\s+(?:endpoint|route|method|record|item|row|entry)|http\s+delete)\b/gi, '');
        return /\b(?:cleanup|clean\s*up|reorganize|refactor|modify\s+structure|fix\s+structure|remove\s+redundant|remove\s+empty|delete\s+redundant|structure\s+project\s+to\s+clean|clean\s+structure)\b/i.test(text)
            || (/\b(?:remove|delete)\b/i.test(text) && /\b(?:still\s+have|redundant|empty|unused|unneeded)\b/i.test(text));
    };
    
    const extractRemovalTarget = (value) => {
        const text = String(value || '').replace(/\s+/g, ' ').trim();
        if (/[├└│─]/.test(text)
            || /\b(?:explicit\s+project\s+tree|tree\s+layout)\b/i.test(text)
            || /\b(?:create|build|generate|setup|scaffold|develop|implement)\s+[\s\S]{0,60}?\b(?:project|api|system|app|application|server|backend)\b/i.test(text)) {
            return null;
        }
        const quotedMatch = text.match(
            /\b(?:file|folder|directory|project|path)\b[\s\S]{0,40}["'`]([^"'`]+)["'`]/i,
        );
        const plainMatch = text.match(
            /\b(?:file|folder|directory|project|path)\b\s+(?:(?:named|called|name(?:\s+is)?)\s+)?([A-Za-z0-9_.-]+(?:[\\/][A-Za-z0-9_.-]+)*)/i,
        );
        const directActionMatch = text.match(
            /\b(?:remove|delete|erase|destroy|clean\s*up|clear|strip)\s+(?:all\s+)?(?:the\s+)?(?:of\s+the\s+)?(?:files?\s+)?["'`]?([A-Za-z0-9_.-]+(?:[\\/][A-Za-z0-9_.-]+)*)["'`]?/i,
        );
        const candidate = quotedMatch?.[1] || plainMatch?.[1] || directActionMatch?.[1] || '';
        if (candidate && INVALID_REMOVAL_TARGETS.has(candidate.trim().toLowerCase())) {
            if (/\b(?:src|validation|schema)\b/i.test(text)) {
                return 'src';
            }
            return null;
        }
    
        const cleaned = cleanRelativeDirectoryPath(candidate);
        if (!cleaned) return null;
        if (cleaned === 'gitkeep' || cleaned.endsWith('/gitkeep')) {
            return cleaned.replace(/(^|[\\/])gitkeep$/, '$1.gitkeep');
        }
        return cleaned;
    };
    
    const extractRenamePaths = (value) => {
        const text = String(value || '').replace(/\s+/g, ' ').trim();
        const match = text.match(
            /\b(?:rename|move|change)\b[\s\S]{0,100}\b(?:folder|directory|project)\b[\s\S]{0,80}\bfrom\s+(["'`]?)([A-Za-z0-9][A-Za-z0-9 _./-]*?)\1\s+to\s+(["'`]?)([A-Za-z0-9][A-Za-z0-9 _./-]*?)\3(?=\s+(?:on|in|inside|while|and|preserve|with|then)\b|[.,;!?]|$)/i,
        );
    
        if (!match) {
            return null;
        }
    
        const sourcePath = cleanRelativeDirectoryPath(match[2].trim());
        const targetPath = cleanRelativeDirectoryPath(match[4].trim());
        if (!sourcePath || !targetPath || sourcePath === targetPath) {
            return null;
        }
    
        return {sourcePath, targetPath};
    };
    
    const normalizeRenamePlan = (tasks, goalPrompt) => {
        const userGoal = getUserGoalText(goalPrompt);
        if (!LOCAL_DESKTOP_OUTPUT_ENABLED || !isRenameRequest(userGoal)) {
            return tasks;
        }
    
        const renamePaths = extractRenamePaths(userGoal);
        if (!renamePaths) {
            return tasks;
        }
    
        return [{
            nodeKey: 'rename_requested_desktop_folder',
            title: `Rename Desktop/${renamePaths.sourcePath} to Desktop/${renamePaths.targetPath}`,
            instruction: `Rename the existing local Desktop folder ${renamePaths.sourcePath} to ${renamePaths.targetPath}. Preserve all files and contents. Do not delete or overwrite any unrelated path.`,
            dependencies: [],
            assignedTool: 'fileManager',
            toolInput: {
                action: 'renameDesktopPath',
                path: renamePaths.sourcePath,
                destination: renamePaths.targetPath,
                kind: 'directory',
            },
        }];
    };
    
    const normalizeStructureCleanupTasks = (tasks, goalPrompt, localDestination = '') => {
        if (!isStructureCleanupRequest(goalPrompt)) {
            return tasks;
        }
    
        let targetProject = cleanRelativeDirectoryPath(localDestination)
            || cleanRelativeDirectoryPath(inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt));
    
        if (targetProject === 'Api-Productions' || !targetProject) {
            if (/Sample-RESTful-API-/i.test(goalPrompt)) {
                targetProject = 'Api-Productions/Sample-RESTful-API-';
            }
        }
    
        let filteredTasks = tasks.filter((task) => {
            const action = String(task.toolInput?.action || '').toLowerCase();
            return action !== 'exportworkspacetodownloads' && action !== 'exportworkspacetodesktop';
        });
    
        const hasRemovalTask = filteredTasks.some((task) => {
            const action = String(task.toolInput?.action || '').toLowerCase();
            return action === 'deletedesktoppath';
        });
    
        if (!hasRemovalTask && targetProject) {
            const projectRoot = targetProject.replace(/^[~\/]*desktops?[\/]+/i, '');
            const srcPath = `${projectRoot}/src`;
            const nodeKey = 'cleanup_redundant_src';
    
            filteredTasks.push({
                nodeKey,
                title: `Remove redundant empty src directory from ${projectRoot}`,
                instruction: `Delete the redundant empty 'src' directory (and nested folders like 'src/validation/schema') from ${projectRoot} to keep the project structure clean and aligned with root-level MVC layout.`,
                dependencies: filteredTasks.map((t) => t.nodeKey),
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'deleteDesktopPath',
                    path: srcPath,
                    kind: 'directory',
                    ignoreMissing: true,
                },
            });
        }
    
        return filteredTasks;
    };
    
    const normalizeRemovalPlan = (tasks, goalPrompt, localDestination = '') => {
        const userGoal = getUserGoalText(goalPrompt);
    
        if (/[├└│─]/.test(goalPrompt)
            || /\b(?:explicit\s+project\s+tree|tree\s+layout)\b/i.test(goalPrompt)
            || !isRemovalRequest(userGoal)) {
            return tasks;
        }
    
        const targetPath = extractRemovalTarget(userGoal);
        if (!targetPath) {
            return tasks;
        }
    
        const isGitkeep = targetPath === '.gitkeep' || targetPath.endsWith('/.gitkeep');
        const explicitlyFolder = !isGitkeep && /\b(?:folder|directory|project)\b/i.test(userGoal);
        const targetLooksLikeFile = isGitkeep || /(?:^|[\\/])\.?[^\\/]+\.[A-Za-z0-9]{1,16}$/.test(targetPath);
        const targetIsFile = !explicitlyFolder && (/\bfile\b/i.test(userGoal) || targetLooksLikeFile);
        const action = LOCAL_DESKTOP_OUTPUT_ENABLED ? 'deleteDesktopPath' : 'delete';
        const location = LOCAL_DESKTOP_OUTPUT_ENABLED ? 'Desktop' : 'workflow workspace';
        const destination = LOCAL_DESKTOP_OUTPUT_ENABLED ? normalizeLocalDestination(localDestination) : null;
        let destinationScope = destination?.location === 'Desktop' ? destination.relativePath : '';
    
        if (!destinationScope && LOCAL_DESKTOP_OUTPUT_ENABLED) {
            const folderMatch = userGoal.match(/\b(?:in|inside|from|within)\s+(?:folder|project|directory\s+)?["'`]?([A-Za-z0-9_-]+(?:[\\/][A-Za-z0-9_-]+)*)["'`]?/i);
            if (folderMatch) {
                destinationScope = folderMatch[1];
            }
        }
    
        const hasNestedTarget = targetPath.includes('/') || targetPath.includes('\\');
        const scopedTargetPath = destinationScope && !hasNestedTarget
            ? `${destinationScope}/${targetPath}`
            : targetPath;
    
        return [{
            nodeKey: 'remove_requested_target',
            title: `Remove ${isGitkeep ? 'all .gitkeep files' : (targetIsFile ? 'file' : 'folder')} ${location}/${scopedTargetPath}`,
            instruction: `Remove the requested ${isGitkeep ? '.gitkeep files' : (targetIsFile ? 'file' : 'folder')} ${scopedTargetPath} from the local ${location}. Do not create or modify any other files.`,
            dependencies: [],
            assignedTool: 'fileManager',
            toolInput: {
                action,
                path: scopedTargetPath,
                ...(targetIsFile ? {kind: 'file'} : {kind: 'directory'}),
                ...(destinationScope ? {searchPath: destinationScope} : {}),
                ...(isGitkeep || /\ball\b/i.test(userGoal) ? {all: true} : {}),
            },
        }];
    };
    
    const buildDeterministicRemovalPlan = (goalPrompt, localDestination = '') => {
        const userGoal = getUserGoalText(goalPrompt);
        const targetPath = extractRemovalTarget(userGoal);
        if (!targetPath || !isRemovalRequest(userGoal)) {
            return null;
        }
    
        const tasks = normalizeRemovalPlan([], userGoal, localDestination);
        if (!tasks.length) {
            return null;
        }
    
        return normalizePlan({
            workflowTitle: 'Remove ' + targetPath,
            summary: 'Remove only the requested target ' + targetPath + '.',
            tasks,
        }, {
            goalPrompt: userGoal,
            localDestination,
        });
    };
    
    const isDesktopExportRequest = (value) => {
        const text = String(value || '');
    
        return LOCAL_DESKTOP_OUTPUT_ENABLED
            && ((/\bfinder\b/i.test(text)
                    && /\b(?:show|save|export|copy|folder|directory|project|files?)\b/i.test(text))
                || /\b(?:show|export|copy|save)\b[\s\S]{0,80}\b(?:folder|directory|project|files?|desktop)\b/i.test(text));
    };
    
    const isDownloadsOutputRequest = (value) => {
        const text = String(value || '');
    
        return LOCAL_DESKTOP_OUTPUT_ENABLED
            && (/\b(?:download|downloads|downloaded)\b/i.test(text)
                || /\b(?:save|store|put)\b[\s\S]{0,60}\b(?:locally|local\s+computer|my\s+computer)\b/i.test(text)
                || /\blocal\s+computer\b/i.test(text));
    };
    
    const isDesktopOutputRequest = (value) => {
        return isExplicitDesktopWriteRequest(value) || isDesktopExportRequest(value);
    };
    
    const isOutputProducingTask = (task) => {
        const tool = String(task.assignedTool || '').trim().toLowerCase();
        const action = String(task.toolInput?.action || '').trim().toLowerCase();
        const text = String(task.instruction || task.title || task.description || '');
    
        if (tool === 'imagegenerator' || tool === 'image_generator') {
            return true;
        }
    
        if (tool === 'filemanager' || tool === 'file_manager') {
            return new Set([
                'createfile',
                'createfiles',
                'writefile',
                'appendfile',
                'updatefile',
                'copyfile',
                'createdesktopfile',
                'exportworkspacetodesktop',
                'exportworkspacetodownloads',
            ]).has(action);
        }
    
        return (tool === 'executecommand' || tool === 'execute_command')
            && /\b(?:create|generate|build|scaffold|write|save|export|compile|install)\b/i.test(text);
    };
    
    const hasLocalExportTask = (tasks) => tasks.some((task) => {
        const tool = String(task.assignedTool || '').trim().toLowerCase();
        const action = String(task.toolInput?.action || '').trim().toLowerCase();
    
        return (tool === 'filemanager' || tool === 'file_manager')
            && /^(?:exportworkspacetodesktop|exportworkspacetodownloads)$/.test(action);
    });
    
    const normalizeDirectoryTask = (task, goalPrompt) => {
        const toolInput = task.toolInput || {};
    
        if (!isDirectoryCreationTask(task, toolInput)) {
            return task;
        }
    
        const directoryPath = inferDirectoryPath(task, toolInput, goalPrompt);
    
        if (!directoryPath) {
            return task;
        }
    
        const targetText = `${goalPrompt || ''} ${task.title || ''} ${task.instruction || ''} ${toolInput.path || ''}`;
        const targetsDesktop = isExplicitDesktopWriteRequest(targetText);
    
        return {
            ...task,
            assignedTool: 'fileManager',
            toolInput: {
                action: targetsDesktop ? 'createDesktopDirectory' : 'createDirectory',
                path: directoryPath,
            },
        };
    };
    
    const cleanRelativeFilePath = (value) => {
        if (typeof value !== 'string') {
            return null;
        }
    
        const cleaned = value
            .trim()
            .replace(/^['"`]|['"`]$/g, '')
            .replace(/^desktop[\\/]+/i, '');
    
        if (
            !cleaned
            || cleaned.startsWith('~')
            || cleaned.startsWith('/')
            || /^[A-Za-z]:[\\/]/.test(cleaned)
            || cleaned.split(/[\\/]/).includes('..')
        ) {
            return null;
        }
    
        return cleaned.replace(/\\/g, '/');
    };
    
    // Desktop project paths must be rooted at the folder explicitly named by the
    // user. LLM output can contain an accidental prefix such as
    // `src/views/Rent-Room`, or repeat the project root more than once. Keeping
    // this normalization in one place prevents later passes from turning that
    // mistake into `Rent-Room/src/views/Rent-Room/...`.
    const canonicalizeProjectPath = (value, projectRootPath) => {
        const cleanPath = cleanRelativeFilePath(value);
        const cleanRoot = cleanRelativeDirectoryPath(projectRootPath);
        if (!cleanPath || !cleanRoot) {
            return null;
        }
    
        const pathSegments = cleanPath.split('/').filter(Boolean);
        const rootSegments = cleanRoot.split('/').filter(Boolean);
        if (!pathSegments.length || !rootSegments.length) {
            return null;
        }
    
        const normalizedPathSegments = pathSegments.map((segment) => segment.toLowerCase());
        const normalizedRootSegments = rootSegments.map((segment) => segment.toLowerCase());
        let rootIndex = -1;
    
        for (let index = 0; index <= pathSegments.length - rootSegments.length; index += 1) {
            const matches = normalizedRootSegments.every((segment, offset) => (
                normalizedPathSegments[index + offset] === segment
            ));
            if (matches) {
                rootIndex = index;
            }
        }
    
        if (rootIndex >= 0) {
            return [
                ...rootSegments,
                ...pathSegments.slice(rootIndex + rootSegments.length),
            ].join('/');
        }
    
        return [cleanRoot, cleanPath].join('/');
    };
    
    const inferNodeProjectSourceDirectory = (task, filePath) => {
        const rawFileName = path.basename(String(filePath || ''));
        const text = `${task?.title || ''} ${task?.instruction || ''} ${filePath || ''}`.toLowerCase();
    
        // Derive the layer from the file name instead of maintaining a fixed
        // feature list. This handles names such as AuthController.js,
        // room_service.js, and payment-routes.js without assuming which modules
        // the user wants to build.
        const fileStem = rawFileName.replace(/\.[^.]+$/, '');
        const camelCaseSuffixMatch = fileStem.match(/(?:^|[a-z0-9])([A-Z][A-Za-z0-9]+)$/);
        const separatorSuffixMatch = fileStem.match(/[_-]([a-z][a-z0-9]+)$/i);
        const taskLayerMatch = text.match(/\b([a-z][a-z0-9_-]*)\s+(?:layer|directory|folder)\b/i);
        const candidate = camelCaseSuffixMatch?.[1] || separatorSuffixMatch?.[1] || taskLayerMatch?.[1] || '';
        const normalizedCandidate = candidate.replace(/[-_]+/g, ' ').trim();
    
        if (normalizedCandidate && /[a-z]/i.test(normalizedCandidate)) {
            const singular = normalizedCandidate.replace(/\s+/g, '').toLowerCase();
            const directoryName = singular.endsWith('s')
                ? singular
                : singular.endsWith('y')
                    ? `${singular.slice(0, -1)}ies`
                    : `${singular}s`;
            return directoryName;
        }
    
        return null;
    };
    
    const normalizeNodeProjectFilePath = (filePath, task, projectRootPath) => {
        const canonicalPath = canonicalizeProjectPath(filePath, projectRootPath);
        if (!canonicalPath) {
            return null;
        }
        return canonicalPath;
    };
    
    const inferProjectSourceDirectories = (tasks, projectRootPath) => {
        const sourceDirectories = new Set();
        const rootPrefix = `${cleanRelativeDirectoryPath(projectRootPath)}/`;
    
        for (const task of tasks) {
            const toolInput = task.toolInput || {};
            const fileEntries = Array.isArray(toolInput.files)
                ? toolInput.files
                : toolInput.files && typeof toolInput.files === 'object'
                    ? Object.entries(toolInput.files).map(([filePath]) => ({path: filePath}))
                    : [{path: toolInput.path}];
    
            for (const entry of fileEntries) {
                const canonicalPath = canonicalizeProjectPath(entry?.path, projectRootPath);
                if (!canonicalPath || !canonicalPath.startsWith(rootPrefix)) {
                    continue;
                }
    
                const relativePath = canonicalPath.slice(rootPrefix.length);
                const inferredSourceDirectory = inferNodeProjectSourceDirectory(task, relativePath);
                const directoryName = inferredSourceDirectory?.split('/').pop();
                if (directoryName) {
                    sourceDirectories.add(directoryName.toLowerCase());
                }
            }
        }
    
        return sourceDirectories;
    };
    
    const normalizeNodeProjectDirectoryPath = (directoryPath, projectRootPath, sourceDirectories = new Set()) => {
        const canonicalPath = canonicalizeProjectPath(directoryPath, projectRootPath);
        if (!canonicalPath) {
            return null;
        }
        return canonicalPath;
    };
    
    const deduplicateProjectDirectoryTasks = (tasks, isDirectoryAction) => {
        const canonicalDirectoryTasks = new Map();
        const redirectedDependencies = new Map();
        const keptTasks = [];
    
        for (const task of tasks) {
            const action = String(task.toolInput?.action || '').trim().toLowerCase();
            if (!isDirectoryAction(action)) {
                keptTasks.push(task);
                continue;
            }
    
            const directoryPath = cleanRelativeDirectoryPath(task.toolInput?.path);
            if (!directoryPath) {
                keptTasks.push(task);
                continue;
            }
    
            const existingTask = canonicalDirectoryTasks.get(directoryPath);
            if (existingTask) {
                redirectedDependencies.set(task.nodeKey, existingTask.nodeKey);
                continue;
            }
    
            canonicalDirectoryTasks.set(directoryPath, task);
            keptTasks.push(task);
        }
    
        if (!redirectedDependencies.size) {
            return keptTasks;
        }
    
        const resolveDependency = (dependency) => {
            let resolved = dependency;
            const visited = new Set();
            while (redirectedDependencies.has(resolved) && !visited.has(resolved)) {
                visited.add(resolved);
                resolved = redirectedDependencies.get(resolved);
            }
            return resolved;
        };
    
        return keptTasks.map((task) => ({
            ...task,
            dependencies: [...new Set((task.dependencies || [])
                .map(resolveDependency)
                .filter((dependency) => dependency !== task.nodeKey))],
        }));
    };
    
    const cleanDesktopRelativePath = (value) => {
        if (typeof value !== 'string') {
            return null;
        }
    
        let cleaned = value
            .trim()
            .replace(/^['"`]|['"`]$/g, '')
            .split(/\.\s*Create or update/i)[0]
            .split(/\s*\[Follow-up/i)[0]
            .split(/\.\s*Do not choose/i)[0]
            .replace(/[.,;!?]+$/, '')
            .replace(/[\\/]$/, '');
    
        const desktopMatch = cleaned.match(/(?:^|[\\/])Desktop[\\/]+(.+)$/i);
        if (desktopMatch) {
            cleaned = desktopMatch[1];
        }
    
        cleaned = cleaned.replace(/^~[\\/]+/, '');
    
        if (
            !cleaned
            || cleaned.startsWith('/')
            || /^[A-Za-z]:[\\/]/.test(cleaned)
            || cleaned.split(/[\\/]/).includes('..')
            || cleaned.includes('\0')
        ) {
            return null;
        }
    
        return cleaned.replace(/\\/g, '/');
    };
    
    const inferDesktopAssetPath = (task, goalPrompt) => {
        const toolInput = task.toolInput || {};
        const directCandidates = [
            toolInput.path,
            toolInput.directory,
            toolInput.directoryPath,
            toolInput.root,
        ];
    
        for (const candidate of directCandidates) {
            const normalized = cleanDesktopRelativePath(candidate);
            if (normalized && normalized !== '.') {
                return normalized;
            }
        }
    
        const commandTokens = String(toolInput.command || '').match(/"[^"\n]*"|'[^'\n]*'|[^\s]+/g) || [];
        const text = `${goalPrompt || ''} ${task.title || ''} ${task.instruction || ''}`;
        const textCandidates = [...commandTokens, text.match(DESKTOP_PATH_PATTERN)?.[0]];
    
        for (const candidate of textCandidates) {
            const normalized = cleanDesktopRelativePath(candidate);
            if (normalized && (/[\\/]Desktop[\\/]/i.test(String(candidate)) || /Desktop/i.test(String(candidate)))) {
                return normalized;
            }
        }
    
        return cleanRelativeDirectoryPath(
            inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt),
        ) || '.';
    };
    
    const isDesktopAssetTask = (task, goalPrompt) => {
        const toolInput = task.toolInput || {};
        const action = String(toolInput.action || '').trim().toLowerCase();
        if (FILE_WRITE_ACTIONS.has(action)
            || DIRECTORY_ACTIONS.has(action)
            || action === 'createdesktopfile'
            || action === 'create_desktop_file'
            || action === 'createdesktopfiles'
            || action === 'create_desktop_files'
            || action === 'updatedesktopfile'
            || action === 'update_desktop_file'
            || action === 'writedesktopfile'
            || action === 'write_desktop_file'
            || action === 'editdesktopfile'
            || action === 'edit_desktop_file'
            || action === 'appenddesktopfile'
            || action === 'append_desktop_file'
            || action === 'deletedesktoppath'
            || action === 'delete_desktop_path'
            || action === 'renamedesktoppath'
            || action === 'rename_desktop_path'
            || action === 'exportworkspacetodesktop'
            || action === 'export_workspace_to_desktop'
            || action === 'exportworkspacetodownloads'
            || action === 'export_workspace_to_downloads') {
            return false;
        }
    
        const {content: _ignoredContent, files: _ignoredFiles, ...metadataInput} = toolInput;
        const taskText = `${task.title || ''} ${task.instruction || ''} ${JSON.stringify(metadataInput)}`;
        const goalText = String(goalPrompt || '');
        const referencesDesktop = /\bdesktop\b/i.test(taskText)
            || /(?:~[\\/]|\/Users\/[^\s/'"`]+[\\/])Desktop[\\/]/i.test(taskText)
            || (/\bdesktop\b/i.test(goalText) && /\b(?:local assets|asset folder)\b/i.test(taskText));
    
        return referencesDesktop
            && (DESKTOP_ASSET_INTENT_PATTERN.test(taskText)
                || /\b(?:local assets|product images|banner images|asset folder)\b/i.test(taskText));
    };
    
    const normalizeDesktopAssetTasks = (tasks, goalPrompt) => tasks.map((task) => {
        if (!isDesktopAssetTask(task, goalPrompt)) {
            return task;
        }
    
        const taskText = `${goalPrompt || ''} ${task.title || ''} ${task.instruction || ''}`;
        const wantsImagesOnly = /\b(?:image|images|banner|product)\b/i.test(taskText);
        const remoteImageUrls = wantsRemoteImageUrls(goalPrompt);
    
        return {
            ...task,
            assignedTool: 'fileManager',
            toolInput: {
                action: 'listDesktopDirectory',
                path: inferDesktopAssetPath(task, goalPrompt),
                ...(wantsImagesOnly ? {imagesOnly: true} : {}),
                ...(remoteImageUrls ? {allowMissing: true} : {}),
            },
        };
    });
    
    const shouldExportWorkspaceToDesktop = (goalPrompt, tasks) => {
        if (!isDesktopOutputRequest(goalPrompt)) {
            return false;
        }
    
        const hasExistingDesktopFileOutput = tasks.some((task) => {
            const tool = String(task.assignedTool || '').trim().toLowerCase();
            const action = String(task.toolInput?.action || '').trim().toLowerCase();
            if (action === 'createdesktopfile' || action === 'create_desktop_file'
                || action === 'exportworkspacetodesktop' || action === 'export_workspace_to_desktop') {
                return true;
            }
    
            if (tool !== 'filemanager' && tool !== 'file_manager') {
                return false;
            }
    
            const files = Array.isArray(task.toolInput?.files) ? task.toolInput.files : [];
            return files.some((file) => /^(?:desktop[\\/]|~[\\/]?desktop[\\/])/i.test(String(file?.path || file?.fileName || '').trim()));
        });
    
        return !hasExistingDesktopFileOutput;
    };
    
    const normalizeLocalExportTasks = (tasks, goalPrompt) => {
        const hasDirectDesktopAction = tasks.some((task) => {
            const action = String(task.toolInput?.action || '').trim().toLowerCase();
            return action === 'createdesktopfile'
                || action === 'create_desktop_file'
                || action === 'createdesktopfiles'
                || action === 'create_desktop_files';
        });
    
        if (!isExplicitDesktopWriteRequest(goalPrompt) && !hasDirectDesktopAction) {
            return tasks;
        }
    
        const keepsDownloads = isDownloadsOutputRequest(goalPrompt);
        const requestedDesktopPath = cleanRelativeDirectoryPath(
            inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt),
        );
        const hasDirectDesktopFileOutput = hasDirectDesktopAction || tasks.some((task) => {
            const tool = String(task.assignedTool || '').trim().toLowerCase();
            const action = String(task.toolInput?.action || '').trim().toLowerCase();
            if (action === 'createdesktopfile'
                || action === 'create_desktop_file'
                || action === 'createdesktopfiles'
                || action === 'create_desktop_files') {
                return true;
            }
    
            if (tool !== 'filemanager' && tool !== 'file_manager') {
                return false;
            }
    
            const filePath = String(task.toolInput?.path || '').trim();
            const files = Array.isArray(task.toolInput?.files) ? task.toolInput.files : [];
            return /^(?:desktop[\\/]|~[\\/]?desktop[\\/])/i.test(filePath)
                || files.some((file) => /^(?:desktop[\\/]|~[\\/]?desktop[\\/])/i.test(String(file?.path || file?.fileName || '').trim()));
        });
    
        const removedKeys = new Set();
        const filteredTasks = tasks.filter((task) => {
            const action = String(task.toolInput?.action || '').trim().toLowerCase();
            const isDownloadsExport = action === 'exportworkspacetodownloads'
                || action === 'export_workspace_to_downloads';
            const isDesktopExport = action === 'exportworkspacetodesktop'
                || action === 'export_workspace_to_desktop';
    
            if (isDownloadsExport && !keepsDownloads) {
                removedKeys.add(task.nodeKey);
                return false;
            }
    
            if (isDesktopExport && hasDirectDesktopFileOutput) {
                removedKeys.add(task.nodeKey);
                return false;
            }
    
            return true;
        });
    
        if (!removedKeys.size && !requestedDesktopPath) {
            return tasks;
        }
    
        return filteredTasks.map((task) => {
            const action = String(task.toolInput?.action || '').trim().toLowerCase();
            const isDesktopExport = action === 'exportworkspacetodesktop'
                || action === 'export_workspace_to_desktop';
    
            if (isDesktopExport && requestedDesktopPath) {
                return {
                    ...task,
                    title: `Export generated output to Desktop/${requestedDesktopPath}`,
                    instruction: `Copy the completed workflow output to the local Desktop folder ${requestedDesktopPath}, excluding generated node_modules dependencies.`,
                    dependencies: (task.dependencies || []).filter((dependency) => !removedKeys.has(dependency)),
                    toolInput: {
                        ...task.toolInput,
                        action: 'exportWorkspaceToDesktop',
                        path: requestedDesktopPath,
                    },
                };
            }
    
            return {
                ...task,
                dependencies: (task.dependencies || []).filter((dependency) => !removedKeys.has(dependency)),
            };
        });
    };
    
    const appendDesktopExportTask = (tasks, goalPrompt, localDestination = '') => {
        // Follow-up changes to an existing local Desktop project are written
        // directly into that project. Exporting the temporary workflow workspace
        // afterward can copy an incomplete tree over the real project and make a
        // successful directory task appear empty in Finder.
        if (isVueProjectSetupRequest(goalPrompt)
            || isNodeProjectSetupRequest(goalPrompt)
            || isExplicitExistingProjectUpdateRequest(goalPrompt)) {
            return tasks;
        }
    
        if (!shouldExportWorkspaceToDesktop(goalPrompt, tasks)) {
            return tasks;
        }
    
        const existingKeys = new Set(tasks.map((task) => task.nodeKey));
        let nodeKey = 'export_desktop';
        let suffix = 2;
        while (existingKeys.has(nodeKey)) {
            nodeKey = `export_desktop_${suffix}`;
            suffix += 1;
        }
    
        const dest = normalizeLocalDestination(localDestination);
        const exportPath = dest?.relativePath
            || cleanRelativeDirectoryPath(
                inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt),
            ) || process.env.LOCAL_DESKTOP_OUTPUT_DIR || 'generated-workflow';
    
        return [
            ...tasks,
            {
                nodeKey,
                title: `Export generated output to Desktop/${exportPath}`,
                instruction: `Copy the completed workflow output to the local Desktop folder ${exportPath}, excluding generated node_modules dependencies.`,
                dependencies: tasks.map((task) => task.nodeKey),
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'exportWorkspaceToDesktop',
                    path: exportPath,
                },
            },
        ];
    };
    
    const appendDownloadsExportTask = (tasks, goalPrompt) => {
        if (
            !LOCAL_DESKTOP_OUTPUT_ENABLED
            || isDesktopOutputRequest(goalPrompt)
            || isNodeProjectSetupRequest(goalPrompt)
            || isStructureCleanupRequest(goalPrompt)
            || isExplicitExistingProjectUpdateRequest(goalPrompt)
            || /\[Follow-up execution context:\s*Target local folder is\s+"Desktop[\\/]/i.test(String(goalPrompt || ''))
            || hasLocalExportTask(tasks)
        ) {
            return tasks;
        }
    
        if (!isDownloadsOutputRequest(goalPrompt) && !tasks.some(isOutputProducingTask)) {
            return tasks;
        }
    
        const exportPath = cleanRelativeDirectoryPath(
            inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt),
        ) || cleanRelativeDirectoryPath(process.env.LOCAL_DOWNLOAD_OUTPUT_DIR) || 'kairo-workflow';
    
        const existingKeys = new Set(tasks.map((task) => task.nodeKey));
        let nodeKey = 'export_downloads';
        let suffix = 2;
        while (existingKeys.has(nodeKey)) {
            nodeKey = `export_downloads_${suffix}`;
            suffix += 1;
        }
    
        return [
            ...tasks,
            {
                nodeKey,
                title: `Export generated output to Downloads/${exportPath}`,
                instruction: `Copy the completed workflow output to the local Downloads folder ${exportPath}, excluding generated node_modules dependencies.`,
                dependencies: tasks.map((task) => task.nodeKey),
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'exportWorkspaceToDownloads',
                    path: exportPath,
                },
            },
        ];
    };
    
    const isDesktopDirectoryTask = (task) => {
        const action = String(task.toolInput?.action || '').trim().toLowerCase();
        return action === 'createdesktopdirectory' || action === 'create_desktop_directory';
    };
    
    const normalizeDesktopFileTasks = (tasks, goalPrompt) => {
        const desktopDirectoryTasks = tasks.filter(isDesktopDirectoryTask);
        const hasDesktopContext = /\[Follow-up execution context:\s*Target local folder is\s+"Desktop[\\/]/i.test(String(goalPrompt || ''));
        const desktopGoal = isExplicitDesktopWriteRequest(goalPrompt)
            || (LOCAL_DESKTOP_OUTPUT_ENABLED && hasDesktopContext && isExplicitExistingProjectUpdateRequest(goalPrompt));
    
        if (!desktopDirectoryTasks.length && !desktopGoal) {
            return tasks;
        }
    
        // Prefer the directory explicitly named in the user prompt over a path
        // supplied by the model. The model path may be malformed or may point to
        // a nested view folder instead of the requested project root.
        const inferredDirectoryPath = inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt)
            || desktopDirectoryTasks[0]?.toolInput?.path;
    
        return tasks.map((task) => {
            if (task.assignedTool !== 'fileManager') {
                return task;
            }
    
            const action = String(task.toolInput?.action || '').trim().toLowerCase();
            const isDesktopFileWriteAction = action === 'createdesktopfile'
                || action === 'create_desktop_file'
                || action === 'createdesktopfiles'
                || action === 'create_desktop_files';
            if (!FILE_WRITE_ACTIONS.has(action) && !isDesktopFileWriteAction) {
                return task;
            }
    
            const dependsOnDesktopDirectory = task.dependencies.some((dependency) => {
                return desktopDirectoryTasks.some((directoryTask) => directoryTask.nodeKey === dependency);
            });
    
            if (!dependsOnDesktopDirectory && !desktopGoal) {
                return task;
            }
    
            if (action === 'createfiles' || action === 'writefiles') {
                const fileEntries = Array.isArray(task.toolInput.files)
                    ? task.toolInput.files
                    : task.toolInput.files && typeof task.toolInput.files === 'object'
                        ? Object.entries(task.toolInput.files).map(([filePath, content]) => ({path: filePath, content}))
                        : [];
                const directoryPath = cleanRelativeDirectoryPath(inferredDirectoryPath);
                const desktopFiles = fileEntries
                    .map((entry) => {
                        const filePath = cleanRelativeFilePath(entry?.path || entry?.fileName);
                        if (!filePath) return null;
    
                        const desktopPath = directoryPath
                            ? canonicalizeProjectPath(filePath, directoryPath)
                            : filePath;
    
                        return {
                            ...entry,
                            path: desktopPath,
                        };
                    })
                    .filter(Boolean);
    
                if (!desktopFiles.length) {
                    return task;
                }
    
                return {
                    ...task,
                    toolInput: {
                        ...task.toolInput,
                        action: DESKTOP_FILES_ACTION,
                        files: desktopFiles,
                    },
                };
            }
    
            const filePath = cleanRelativeFilePath(task.toolInput.path);
            if (!filePath) {
                return task;
            }
    
            const directoryPath = cleanRelativeDirectoryPath(inferredDirectoryPath);
            const desktopPath = directoryPath
                ? canonicalizeProjectPath(filePath, directoryPath)
                : filePath;
    
            return {
                ...task,
                toolInput: {
                    ...task.toolInput,
                    action: DESKTOP_FILE_ACTION,
                    path: desktopPath,
                },
            };
        });
    };
    
    const isIndexHtmlRequest = (goalPrompt) => {
        const text = String(goalPrompt || '');
        return LOCAL_DESKTOP_OUTPUT_ENABLED
            && /\bindex\.html\b/i.test(text)
            && /\b(?:create|generate|build|make|write)\b/i.test(text)
            && /\b(?:landing\s+page|homepage|web\s*page|website|html)\b/i.test(text);
    };
    
    const ensureDesktopIndexTask = (tasks, goalPrompt) => {
        if (!isIndexHtmlRequest(goalPrompt)) {
            return tasks;
        }
    
        const directoryPath = cleanRelativeDirectoryPath(
            tasks.find(isDesktopDirectoryTask)?.toolInput?.path
                || inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt),
        );
    
        if (!directoryPath) {
            return tasks;
        }
    
        const nextTasks = [...tasks];
        let directoryTask = nextTasks.find((task) => (
            isDesktopDirectoryTask(task)
            && cleanRelativeDirectoryPath(task.toolInput?.path) === directoryPath
        ));
    
        if (!directoryTask) {
            const existingKeys = new Set(nextTasks.map((task) => task.nodeKey));
            let nodeKey = 'create_desktop_directory';
            let suffix = 2;
            while (existingKeys.has(nodeKey)) {
                nodeKey = `create_desktop_directory_${suffix}`;
                suffix += 1;
            }
    
            directoryTask = {
                nodeKey,
                title: `Create Desktop directory ${directoryPath}`,
                instruction: `Create a directory named ${directoryPath} on the local Desktop.`,
                dependencies: [],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopDirectory',
                    path: directoryPath,
                },
            };
            nextTasks.unshift(directoryTask);
        }
    
        const isIndexTask = (task) => {
            const taskPath = String(task.toolInput?.path || '').replace(/\\/g, '/');
            const taskText = `${task.title || ''} ${task.instruction || ''} ${taskPath}`;
            return /(?:^|\/)index\.html$/i.test(taskPath) || /\bindex\.html\b/i.test(taskText);
        };
    
        const existingIndexTask = nextTasks.find(isIndexTask);
        if (existingIndexTask) {
            const requestedPath = cleanRelativeFilePath(existingIndexTask.toolInput?.path) || 'index.html';
            const desktopPath = requestedPath === directoryPath || requestedPath.startsWith(`${directoryPath}/`)
                ? requestedPath
                : `${directoryPath}/${requestedPath}`;
    
            return nextTasks.map((task) => {
                if (task !== existingIndexTask) {
                    return task;
                }
    
                return {
                    ...task,
                    title: `Create ${directoryPath}/index.html homepage`,
                    instruction: `Create a homepage for ${extractHomepageTopic(goalPrompt) || 'the requested subject'} in ${directoryPath}/index.html.`,
                    assignedTool: 'fileManager',
                    dependencies: [...new Set([...(task.dependencies || []), directoryTask.nodeKey])],
                    toolInput: {
                        ...task.toolInput,
                        action: DESKTOP_FILE_ACTION,
                        mode: task.toolInput?.mode || 'create',
                        path: desktopPath,
                    },
                };
            });
        }
    
        const existingKeys = new Set(nextTasks.map((task) => task.nodeKey));
        let nodeKey = 'create_desktop_index_html';
        let suffix = 2;
        while (existingKeys.has(nodeKey)) {
            nodeKey = `create_desktop_index_html_${suffix}`;
            suffix += 1;
        }
    
        return [
            ...nextTasks,
            {
                nodeKey,
                title: `Create ${directoryPath}/index.html homepage`,
                instruction: `Create a homepage for ${extractHomepageTopic(goalPrompt) || 'the requested subject'} in ${directoryPath}/index.html.`,
                dependencies: [directoryTask.nodeKey],
                assignedTool: 'fileManager',
                toolInput: {
                    action: DESKTOP_FILE_ACTION,
                    mode: 'create',
                    path: `${directoryPath}/index.html`,
                    content: '',
                },
            },
        ];
    };
    
    const isDynamicHomepageImageRequest = (goalPrompt) => {
        const text = String(goalPrompt || '');
        return isIndexHtmlRequest(goalPrompt)
            && /\b(?:image|images|photo|photos|picture|pictures|logo|logos|icon|icons|banner|banners|url|urls|link|links|remote|external|cdn)\b/i.test(text);
    };
    
    const containsDynamicImagePlaceholder = (value) => {
        if (typeof value === 'string') {
            return /\{\{imageUrl:[A-Za-z0-9_-]+\}\}/.test(value);
        }
    
        if (!value || typeof value !== 'object') {
            return false;
        }
    
        try {
            return /\{\{imageUrl:[A-Za-z0-9_-]+\}\}/.test(JSON.stringify(value));
        } catch (_) {
            return false;
        }
    };
    
    const extractDynamicImageDependencyKeys = (value) => {
        if (!containsDynamicImagePlaceholder(value)) {
            return [];
        }
    
        try {
            return [...new Set(
                [...JSON.stringify(value).matchAll(/\{\{imageUrl:([A-Za-z0-9_-]+)\}\}/g)]
                    .map((match) => match[1]),
            )];
        } catch (_) {
            return [];
        }
    };
    
    const synchronizeDynamicImageDependencies = (tasks) => {
        const taskKeys = new Set((Array.isArray(tasks) ? tasks : []).map((task) => String(task.nodeKey || '')));
        const referencedImageKeys = new Set();
    
        for (const task of (Array.isArray(tasks) ? tasks : [])) {
            for (const nodeKey of extractDynamicImageDependencyKeys(task.toolInput)) {
                if (taskKeys.has(nodeKey)) {
                    referencedImageKeys.add(nodeKey);
                }
            }
        }
    
        if (!referencedImageKeys.size) {
            return tasks;
        }
    
        return tasks.map((task) => {
            if (!referencedImageKeys.has(String(task.nodeKey || ''))) {
                return task;
            }
    
            if (task.assignedTool === REMOTE_IMAGE_SEARCH_TOOL) {
                return {
                    ...task,
                    toolInput: {
                        ...(task.toolInput || {}),
                        imageSearch: true,
                    },
                };
            }
    
            return {
                ...task,
                assignedTool: IMAGE_GENERATOR_TOOL,
                toolInput: {
                    ...(task.toolInput || {}),
                    outputMode: 'url',
                },
            };
        }).map((task) => {
            const dependencyKeys = extractDynamicImageDependencyKeys(task.toolInput);
            if (!dependencyKeys.length) {
                return task;
            }
    
            return {
                ...task,
                dependencies: [...new Set([
                    ...(Array.isArray(task.dependencies) ? task.dependencies : []),
                    ...dependencyKeys.filter((nodeKey) => taskKeys.has(nodeKey)),
                ])],
            };
        });
    };
    
    const isLogoRequest = (goalPrompt) => /\b(?:logo|logos|brand\s+mark|wordmark|logomark|favicon)\b/i.test(String(goalPrompt || ''));
    
    const createHomepageImagePrompt = (goalPrompt, index, {logo = false} = {}) => {
        const brief = String(goalPrompt || '').replace(/\s+/g, ' ').trim().slice(0, 1200);
        const assetDescription = logo
            ? 'a clean, recognizable brand logo or mark'
            : 'a polished website image that matches the requested subject';
        const logoRules = logo
            ? 'Use a simple silhouette, strong contrast, and a transparent or plain background. Do not render a product mockup, browser screenshot, watermark, or unrelated text.'
            : 'Use the requested subject, style, colors, composition, and mood. Do not add unrelated subjects, watermarks, or logos unless the user explicitly requested them.';
    
        return `Create ${assetDescription} for image asset ${index + 1}, following this user brief exactly: "${brief}". ${logoRules} Return the visual asset itself, not a written explanation.`;
    };
    
    const normalizeHomepageImageReferences = (content, imagePrefix) => {
        if (typeof content !== 'string' || !content.trim()) {
            return content;
        }
    
        let imageIndex = 0;
        const nextPlaceholder = () => {
            imageIndex += 1;
            return `{{imageUrl:${imagePrefix}${imageIndex}}}`;
        };
    
        let normalized = content.replace(/\{\{imageUrl:[A-Za-z0-9_-]+\}\}/g, nextPlaceholder);
        normalized = normalized.replace(/(<img\b[^>]*\bsrc\s*=\s*)(["'])([^"']*)(\2)/gi, (match, prefix, quote, source) => {
            if (/\{\{imageUrl:[A-Za-z0-9_-]+\}\}/i.test(source)) {
                return match;
            }
    
            return /^https?:\/\//i.test(source.trim())
                ? `${prefix}${quote}${nextPlaceholder()}${quote}`
                : match;
        });
        normalized = normalized.replace(/url\(\s*(["']?)(https?:\/\/[^)"']+)\1\s*\)/gi, (match, quote) => {
            return `url(${quote}${nextPlaceholder()}${quote})`;
        });
    
        return normalized;
    };
    
    const escapeHtmlAttribute = (value) => String(value || '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/'/g, '&#39;');
    
    const injectHomepageImagePlaceholder = (content, goalPrompt, imagePrefix) => {
        const topic = extractHomepageTopic(goalPrompt) || 'requested subject';
        const alt = escapeHtmlAttribute(`${topic} image`);
        const markup = `\n<section class="generated-image" aria-label="${alt}">\n  <img src="{{imageUrl:${imagePrefix}1}}" alt="${alt}" loading="lazy" />\n</section>\n`;
        const closingTag = String(content || '').match(/<\/(?:main|body)>/i);
    
        if (closingTag && closingTag.index !== undefined) {
            return `${content.slice(0, closingTag.index)}${markup}${content.slice(closingTag.index)}`;
        }
    
        return `${content}${markup}`;
    };
    
    const ensureHomepageImageTasks = (tasks, goalPrompt) => {
        const indexTask = tasks.find((task) => {
            const taskPath = String(task.toolInput?.path || '').replace(/\\/g, '/');
            return /(?:^|\/)index\.html$/i.test(taskPath) || /\bindex\.html\b/i.test(`${task.title || ''} ${task.instruction || ''}`);
        });
    
        if (!indexTask) {
            return tasks;
        }
    
        // A model-generated homepage may contain an image placeholder even when
        // the user's prompt did not explicitly mention images. Keep the workflow
        // self-contained in that case by generating the referenced dependency.
        const hasDynamicImagePlaceholder = containsDynamicImagePlaceholder(indexTask.toolInput);
        if (!isDynamicHomepageImageRequest(goalPrompt) && !hasDynamicImagePlaceholder) {
            return tasks;
        }
    
        const isProductHomepage = /\b(?:product|products|catalog|shop|store|collection)\b/i.test(String(goalPrompt || ''));
        const logoHomepage = isLogoRequest(goalPrompt) && !isProductHomepage;
        const internetImageSearch = INTERNET_IMAGE_INTENT_PATTERN.test(String(goalPrompt || ''));
        const imagePrefix = logoHomepage ? 'homepage_logo_image_' : (isProductHomepage ? 'homepage_product_image_' : 'homepage_feature_image_');
        const originalContent = typeof indexTask.toolInput?.content === 'string'
            ? indexTask.toolInput.content
            : '';
        let normalizedContent = normalizeHomepageImageReferences(originalContent, imagePrefix);
        let placeholderKeys = [...new Set(
            [...normalizedContent.matchAll(/\{\{imageUrl:([A-Za-z0-9_-]+)\}\}/g)].map((match) => match[1]),
        )];
        if (!placeholderKeys.length) {
            normalizedContent = injectHomepageImagePlaceholder(normalizedContent, goalPrompt, imagePrefix);
            placeholderKeys = [...new Set(
                [...normalizedContent.matchAll(/\{\{imageUrl:([A-Za-z0-9_-]+)\}\}/g)].map((match) => match[1]),
            )];
        }
    
        if (!placeholderKeys.length) {
            throw new Error('Unable to add a dynamic image placeholder to index.html for the requested image URL.');
        }
    
        const count = Math.max(
            extractProductCount(goalPrompt) || (isProductHomepage ? 3 : 1),
            placeholderKeys.length,
        );
        const directoryTask = tasks.find(isDesktopDirectoryTask);
        const homepageImageTaskPattern = /^homepage_(?:product|feature|logo)_image_/;
        const existingImageTasks = tasks.filter((task) => String(task.nodeKey || '').startsWith(imagePrefix));
        const imageTasks = [];
    
        for (let index = 0; index < count; index += 1) {
            const nodeKey = `${imagePrefix}${index + 1}`;
            const existingTask = existingImageTasks.find((task) => task.nodeKey === nodeKey);
            const generatedTask = existingTask || {
                nodeKey,
                title: `${internetImageSearch ? 'Find homepage image online' : (logoHomepage ? 'Generate homepage logo' : 'Generate homepage image')} ${index + 1}`,
                instruction: internetImageSearch
                    ? `Find a direct image URL from the internet for ${logoHomepage ? 'the requested logo' : `image ${index + 1}`} in the requested homepage.`
                    : `Generate a fresh remote image URL for ${logoHomepage ? 'the requested logo' : `image ${index + 1}`} in the requested homepage.`,
                dependencies: directoryTask ? [directoryTask.nodeKey] : [],
                assignedTool: internetImageSearch ? REMOTE_IMAGE_SEARCH_TOOL : IMAGE_GENERATOR_TOOL,
                toolInput: {},
            };
            const existingToolInput = generatedTask.toolInput && typeof generatedTask.toolInput === 'object'
                ? generatedTask.toolInput
                : {};
    
            // Homepage placeholders are resolved from image URLs at runtime. Keep
            // pre-existing model-generated image tasks on that URL path too;
            // otherwise an older task without outputMode silently falls back to
            // Gemini image generation and can stop the entire project workflow
            // when the image-model quota is exhausted.
            const topic = extractHomepageTopic(goalPrompt) || 'the requested subject';
            imageTasks.push({
                ...generatedTask,
                assignedTool: internetImageSearch ? REMOTE_IMAGE_SEARCH_TOOL : IMAGE_GENERATOR_TOOL,
                dependencies: [...new Set([
                    ...(Array.isArray(generatedTask.dependencies) ? generatedTask.dependencies : []),
                    ...(directoryTask ? [directoryTask.nodeKey] : []),
                ])],
                toolInput: internetImageSearch
                    ? {
                        ...existingToolInput,
                        query: typeof existingToolInput.query === 'string' && existingToolInput.query.trim()
                            ? existingToolInput.query
                            : `${topic} ${logoHomepage ? 'logo' : 'photo'} site:unsplash.com/photos`,
                        imageSearch: true,
                        maxResults: Math.min(Math.max(Number(existingToolInput.maxResults) || 3, 1), 5),
                    }
                    : {
                        ...existingToolInput,
                        prompt: typeof existingToolInput.prompt === 'string' && existingToolInput.prompt.trim()
                            ? existingToolInput.prompt
                            : createHomepageImagePrompt(goalPrompt, index, {logo: logoHomepage}),
                        aspectRatio: existingToolInput.aspectRatio || (logoHomepage ? '1:1' : '3:4'),
                        outputMode: 'url',
                    },
            });
        }
    
        const imageNodeKeys = imageTasks.map((task) => task.nodeKey);
        const imageNodeKeySet = new Set(imageNodeKeys);
        const nextTasks = tasks
            .filter((task) => !homepageImageTaskPattern.test(String(task.nodeKey || '')) || imageNodeKeySet.has(task.nodeKey))
            .map((task) => task === indexTask
                ? {
                    ...task,
                    dependencies: [...new Set([...(task.dependencies || []), ...imageNodeKeys])],
                    toolInput: {
                        ...task.toolInput,
                        content: normalizedContent,
                    },
                }
                : task);
    
        return [
            ...nextTasks.filter((task) => !imageNodeKeySet.has(task.nodeKey)),
            ...imageTasks,
        ];
    };
    
    const ensureHomepageContent = (tasks, goalPrompt) => {
        if (!isIndexHtmlRequest(goalPrompt)) {
            return tasks;
        }
    
        const indexTask = tasks.find((task) => {
            const taskPath = String(task.toolInput?.path || '').replace(/\\/g, '/');
            return /(?:^|\/)index\.html$/i.test(taskPath) || /\bindex\.html\b/i.test(`${task.title || ''} ${task.instruction || ''}`);
        });
        const content = indexTask?.toolInput?.content;
    
        if (!indexTask || typeof content !== 'string' || !content.trim()) {
            throw new Error('The planner must generate complete index.html content from the user prompt; static homepage fallbacks are disabled.');
        }
    
        return tasks;
    };
    
    const isRuntimeCrashOrErrorReport = (text) => {
        const raw = String(text || '');
        return /\b(?:EADDRINUSE|address\s+already\s+in\s+use|MODULE_NOT_FOUND|Cannot\s+find\s+module|app\s+crashed|Unhandled\s+'error'|throw\s+er;|still\s+eror|still\s+error|node:events|code:\s*['"][A-Z0-9_-]+['"]|errno:\s*-\d+|fatal\s+error|crashed|stack\s+trace)\b/i.test(raw)
            || /(?:^|\n)\s*at\s+[\w\s.<>]+\s*\([^)]+:\d+:\d+\)/.test(raw)
            || /\b(?:nodemon|node)\b[^\n]*\b(?:app|server)\b[^\n]*\berror\b/i.test(raw);
    };
    
    const extractDesktopFileNames = (goalPrompt) => {
        const text = String(goalPrompt || '');
        if (isRuntimeCrashOrErrorReport(text)) {
            return [];
        }
        const candidates = new Set();
        const filePattern = /\b[A-Za-z0-9][A-Za-z0-9._-]*\.(?:html?|css|js|mjs|cjs|ts|tsx|jsx|json|java|py|go|rs|md|txt|vue|xml|yml|yaml|sql)\b/gi;
    
        for (const match of text.matchAll(filePattern)) {
            candidates.add(match[0]);
        }
    
        const quotedFilePattern = /\bfile\b[\s\S]{0,40}\b(?:named|called|name)\b\s*["']([^"']+)["']/gi;
        for (const match of text.matchAll(quotedFilePattern)) {
            candidates.add(match[1]);
        }
    
        return [...candidates]
            .map((candidate) => cleanRelativeFilePath(candidate))
            .filter((candidate) => candidate && !candidate.includes('/'))
            .filter((candidate) => !/^(?:node|express|vue|react|next|application|object)\.js$/i.test(candidate))
            .filter((candidate) => !candidate.includes('node_modules'))
            .filter((candidate, index, all) => all.indexOf(candidate) === index);
    };
    
    const extractProjectTreeLayout = (goalPrompt) => {
        if (isRuntimeCrashOrErrorReport(goalPrompt)) {
            return { rootName: null, directories: [], files: [] };
        }
        const directories = new Set();
        const files = new Set();
        const directoryStack = [];
        let rootName = null;
        let inRootFilesSection = false;
        let currentSectionDirectory = null;
        let previousNonEmptyLine = '';
        const treeEntryPattern = /^((?:(?:│|\|)\s{3}| {4})*)(?:├──|└──|\|--)\s*([^\s#]+)(?:\s+.*)?$/;
        const treeRootHeaderPattern = /^([A-Za-z0-9][A-Za-z0-9._-]*)\/\s*(?:[#(].*)?$/;
    
        for (const line of String(goalPrompt || '').split(/\r?\n/)) {
            const trimmedLine = line.trim();
    
            // Many users describe a project tree with Markdown bullets instead of
            // box-drawing characters, for example:
            //   - src/controllers/ -> auth.controller.js, user.controller.js
            //   - Root Files: -> server.js, app.js
            // Treat that format as an explicit acceptance contract too. The old
            // parser only understood `├──`/`└──`, so large requests silently lost
            // most of their requested files before planning started.
            if (/\broot\s+files?\b/i.test(trimmedLine)) {
                inRootFilesSection = true;
                currentSectionDirectory = null;
                if (trimmedLine) previousNonEmptyLine = trimmedLine;
                continue;
            }
    
            // Folder section headers like: **src/services/**, `src/services/`, src/services/:, or ### src/services/
            const cleanCandidate = trimmedLine.replace(/^[*_`#\s]+|[*_`#\s:]+$/g, '').trim();
            const isDirHeading = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\/?$/.test(cleanCandidate)
                && (trimmedLine.includes('/') || trimmedLine.includes('**') || trimmedLine.startsWith('`') || trimmedLine.endsWith(':'))
                && !/\b(?:stack|feature|requirement|technology|security|specification|endpoint|database)\b/i.test(cleanCandidate);
    
            if (isDirHeading) {
                const parsedDir = cleanRelativeDirectoryPath(cleanCandidate.replace(/[\\/]+$/, ''));
                if (parsedDir && parsedDir !== '.') {
                    currentSectionDirectory = parsedDir;
                    directories.add(parsedDir);
                    inRootFilesSection = false;
                    if (trimmedLine) previousNonEmptyLine = trimmedLine;
                    continue;
                }
            }
    
            // Bullets under a folder section header
            if (currentSectionDirectory && /^[-*]\s+/.test(trimmedLine)) {
                const rawFile = trimmedLine.replace(/^[-*]\s+/, '').replace(/^[`*']+|[`*']+$/g, '').trim();
                if (rawFile.endsWith('/')) {
                    const subDir = cleanRelativeDirectoryPath(`${currentSectionDirectory}/${rawFile}`);
                    if (subDir) directories.add(subDir);
                } else {
                    const cleanFile = cleanRelativeFilePath(rawFile);
                    if (cleanFile && !cleanFile.includes('/') && /\.[A-Za-z0-9_-]+$/.test(cleanFile)) {
                        files.add(`${currentSectionDirectory}/${cleanFile}`);
                    }
                }
                if (trimmedLine) previousNonEmptyLine = trimmedLine;
                continue;
            }
    
            if (currentSectionDirectory && trimmedLine && !/^[-*]\s+/.test(trimmedLine) && !/^[`*#]/.test(trimmedLine)) {
                currentSectionDirectory = null;
            }
    
            const structuredBulletMatch = line.match(/^\s*[-*]\s*`?([^`→]+?)`?\s*(?:→|->)\s*(.+?)\s*$/);
            if (structuredBulletMatch) {
                const rawDirectory = structuredBulletMatch[1]
                    .trim()
                    .replace(/^['"`]|['"`]$/g, '')
                    .replace(/[\s:]+$/, '')
                    .replace(/[\\/]+$/, '');
                const directoryPath = cleanRelativeDirectoryPath(rawDirectory);
                if (directoryPath && directoryPath !== '.') {
                    directories.add(directoryPath);
    
                    const entries = structuredBulletMatch[2]
                        .split(/,|\s+and\s+/i)
                        .map((entry) => entry
                            .trim()
                            .replace(/^['"`]|['"`]$/g, '')
                            .replace(/[),;]+$/, ''))
                        .filter(Boolean);
    
                    for (const entry of entries) {
                        if (entry.endsWith('/')) {
                            const nestedDirectory = cleanRelativeDirectoryPath(`${directoryPath}/${entry}`);
                            if (nestedDirectory) directories.add(nestedDirectory);
                            continue;
                        }
    
                        const fileName = cleanRelativeFilePath(entry);
                        if (fileName && !fileName.includes('/') && /\.[A-Za-z0-9_-]+$/.test(fileName)) {
                            files.add(`${directoryPath}/${fileName}`);
                        }
                    }
                }
    
                if (trimmedLine) previousNonEmptyLine = trimmedLine;
                continue;
            }
    
            // Root files are commonly written as one filename per bullet after a
            // `Root Files:` heading. Keep this state local to the current prompt;
            // it is reset when the next prose section begins.
            if (inRootFilesSection && /^[-*]\s+/.test(trimmedLine)) {
                const rootFile = cleanRelativeFilePath(trimmedLine.replace(/^[-*]\s+/, '').trim());
                if (rootFile && !rootFile.includes('/') && /\.[A-Za-z0-9_-]+$/.test(rootFile)) {
                    files.add(rootFile);
                    if (trimmedLine) previousNonEmptyLine = trimmedLine;
                    continue;
                }
            }
    
            if (inRootFilesSection && trimmedLine && !/^[-*]\s+/.test(trimmedLine)) {
                inRootFilesSection = false;
            }
    
            const match = line.match(treeEntryPattern);
            if (!match) {
                if (trimmedLine) {
                    previousNonEmptyLine = trimmedLine;
                }
                continue;
            }
    
            if (!rootName && previousNonEmptyLine) {
                const headerMatch = previousNonEmptyLine.match(treeRootHeaderPattern);
                if (headerMatch && headerMatch[1] && !headerMatch[1].includes('.')) {
                    rootName = headerMatch[1];
                }
            }
    
            const depth = (match[1].match(/(?:│|\|)\s{3}| {4}/g) || []).length;
            const rawName = match[2].replace(/[),;]+$/, '');
            const isDirectory = /[\\/]$/.test(rawName);
            const entryName = rawName.replace(/[\\/]+$/, '');
    
            if (!entryName || entryName === '.' || entryName === '..') {
                continue;
            }
    
            directoryStack.length = depth;
            const relativePath = cleanRelativeFilePath([...directoryStack, entryName].join('/'));
            if (!relativePath) {
                continue;
            }
    
            if (isDirectory) {
                directories.add(relativePath);
                directoryStack[depth] = entryName;
            } else {
                files.add(relativePath);
            }
        }
    
        // package.json and similar root config files are often mentioned in prose
        // rather than repeated in the tree. When an explicit tree already lists
        // files, only supplement standard root config/doc files (do not hoist
        // prose data files like users.json out of data/ to root).
        const ROOT_CONFIG_PROSE_FILES = new Set([
            'package.json',
            'tsconfig.json',
            'jsconfig.json',
            '.env',
            '.env.example',
            '.gitignore',
            'readme.md',
            'dockerfile',
            'docker-compose.yml',
            'docker-compose.yaml',
            'vite.config.js',
            'vite.config.ts',
        ]);
        const hasExplicitTreeEntries = files.size > 0 || directories.size > 0;
        const treeFileNames = new Set(
            [...files].map((filePath) => path.basename(filePath).toLowerCase()),
        );
        for (const fileName of extractDesktopFileNames(goalPrompt)) {
            const lowerName = fileName.toLowerCase();
            if (hasExplicitTreeEntries && !ROOT_CONFIG_PROSE_FILES.has(lowerName)) {
                continue;
            }
            if (!fileName.includes('/') && !treeFileNames.has(lowerName)) {
                files.add(fileName);
            }
        }
    
        // A file path implies every parent directory even if the prompt omitted an
        // intermediate `foo/` line from its tree.
        for (const filePath of files) {
            const segments = filePath.split('/');
            for (let index = 1; index < segments.length; index += 1) {
                directories.add(segments.slice(0, index).join('/'));
            }
        }
    
        return {
            rootName,
            directories: [...directories],
            files: [...files],
        };
    };
    
    const extractRequestedHtmlFileName = (goalPrompt) => {
        return extractDesktopFileNames(goalPrompt)
            .find((fileName) => /\.html?$/i.test(fileName)) || null;
    };
    
    const getHtmlContentFromTask = (task, fileName) => {
        const toolInput = task.toolInput || {};
    
        if (typeof toolInput.content === 'string') {
            return toolInput.content;
        }
    
        const fileEntry = Array.isArray(toolInput.files)
            ? toolInput.files.find((entry) => {
                const entryPath = String(entry?.path || entry?.fileName || '').replace(/\\/g, '/');
                return path.basename(entryPath).toLowerCase() === fileName.toLowerCase();
            })
            : null;
    
        return typeof fileEntry?.content === 'string' ? fileEntry.content : null;
    };
    
    const ensureRequestedHtmlTask = (tasks, goalPrompt) => {
        if (
            !isHtmlSourceRequest(goalPrompt)
            || isExplicitDesktopWriteRequest(goalPrompt)
        ) {
            return tasks;
        }
    
        const fileName = extractRequestedHtmlFileName(goalPrompt);
        if (!fileName) {
            return tasks;
        }
    
        const existingTask = tasks.find((task) => {
            const taskPath = String(task.toolInput?.path || '').replace(/\\/g, '/');
            const taskText = `${task.title || ''} ${task.instruction || ''} ${taskPath}`.toLowerCase();
            return path.basename(taskPath).toLowerCase() === fileName.toLowerCase()
                || taskText.includes(fileName.toLowerCase())
                || (Array.isArray(task.toolInput?.files)
                    && task.toolInput.files.some((entry) => (
                        path.basename(String(entry?.path || entry?.fileName || '').replace(/\\/g, '/')).toLowerCase()
                        === fileName.toLowerCase()
                    )));
        });
    
        const content = existingTask ? getHtmlContentFromTask(existingTask, fileName) : null;
        if (!existingTask || typeof content !== 'string' || !content.trim()) {
            throw new Error(
                `The planner must create the requested ${fileName} source file with complete HTML content. Do not generate ${fileName}.png or use imageGenerator unless the user explicitly requests an image.`,
            );
        }
    
        if (existingTask.assignedTool === 'fileManager'
            && String(existingTask.toolInput?.action || '').trim().toLowerCase() === 'createfiles') {
            return tasks;
        }
    
        return tasks.map((task) => {
            if (task !== existingTask) {
                return task;
            }
    
            return {
                ...task,
                title: `Create ${fileName} homepage`,
                instruction: `Create the requested ecommerce homepage in ${fileName}.`,
                assignedTool: 'fileManager',
                toolInput: {
                    ...task.toolInput,
                    action: 'create',
                    mode: task.toolInput?.mode || 'create',
                    path: fileName,
                    content,
                },
            };
        });
    };
    
    const ensureDesktopPromptFileTasks = (tasks, goalPrompt) => {
        if (!isExplicitDesktopWriteRequest(goalPrompt)) {
            return tasks;
        }
    
        // An explicit project tree is handled after Node project paths have been
        // canonicalized. Creating basename-only files here would lose paths such
        // as src/controllers/authController.js.
        if (extractProjectTreeLayout(goalPrompt).files.length > 0) {
            return tasks;
        }
    
        const fileNames = extractDesktopFileNames(goalPrompt);
        if (!fileNames.length) {
            return tasks;
        }
    
        const directoryPath = cleanRelativeDirectoryPath(
            tasks.find(isDesktopDirectoryTask)?.toolInput?.path
                || inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt),
        );
    
        const nextTasks = [...tasks];
        let directoryTask = directoryPath
            ? nextTasks.find((task) => (
                isDesktopDirectoryTask(task)
                && cleanRelativeDirectoryPath(task.toolInput?.path) === directoryPath
            ))
            : null;
    
        if (directoryPath && !directoryTask) {
            const existingKeys = new Set(nextTasks.map((task) => task.nodeKey));
            let nodeKey = 'create_desktop_directory';
            let suffix = 2;
            while (existingKeys.has(nodeKey)) {
                nodeKey = `create_desktop_directory_${suffix}`;
                suffix += 1;
            }
    
            directoryTask = {
                nodeKey,
                title: `Create Desktop directory ${directoryPath}`,
                instruction: `Create a directory named ${directoryPath} on the local Desktop.`,
                dependencies: [],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopDirectory',
                    path: directoryPath,
                },
            };
            nextTasks.unshift(directoryTask);
        }
    
        for (const fileName of fileNames) {
            const existingTask = nextTasks.find((task) => {
                const taskPath = String(task.toolInput?.path || '').replace(/\\/g, '/');
                const taskText = `${task.title || ''} ${task.instruction || ''} ${taskPath}`;
                return path.basename(taskPath).toLowerCase() === fileName.toLowerCase()
                    || new RegExp(`\\b${fileName.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}\\b`, 'i').test(taskText);
            });
    
            if (existingTask) {
                const requestedPath = cleanRelativeFilePath(existingTask.toolInput?.path) || fileName;
                const desktopPath = directoryPath
                    ? (requestedPath === directoryPath || requestedPath.startsWith(`${directoryPath}/`)
                        ? requestedPath
                        : `${directoryPath}/${requestedPath}`)
                    : requestedPath;
                const fileEntry = Array.isArray(existingTask.toolInput?.files)
                    ? existingTask.toolInput.files.find((entry) => (
                        path.basename(String(entry?.path || entry?.fileName || '').replace(/\\/g, '/')).toLowerCase()
                        === fileName.toLowerCase()
                    ))
                    : null;
                const existingContent = typeof existingTask.toolInput?.content === 'string'
                    ? existingTask.toolInput.content.trim()
                    : typeof fileEntry?.content === 'string' ? fileEntry.content : '';
                const isHomepageFile = /^index\.html?$/i.test(fileName) && isIndexHtmlRequest(goalPrompt);
    
                const taskIndex = nextTasks.indexOf(existingTask);
                nextTasks[taskIndex] = {
                    ...existingTask,
                    title: isHomepageFile
                        ? `Create ${directoryPath ? `${directoryPath}/` : ''}${fileName} homepage`
                        : `Create Desktop file ${fileName}`,
                    instruction: isHomepageFile
                        ? `Create a homepage for ${extractHomepageTopic(goalPrompt) || 'the requested subject'} in ${directoryPath ? `${directoryPath}/` : ''}${fileName}.`
                        : directoryPath
                            ? `Create ${fileName} inside the Desktop directory ${directoryPath}.`
                            : `Create ${fileName} directly on the local Desktop.`,
                    assignedTool: 'fileManager',
                    dependencies: [...new Set([
                        ...(existingTask.dependencies || []),
                        ...(directoryTask ? [directoryTask.nodeKey] : []),
                    ])],
                    toolInput: {
                        ...existingTask.toolInput,
                        action: DESKTOP_FILE_ACTION,
                        mode: existingTask.toolInput?.mode || 'create',
                        path: desktopPath,
                        // Preserve the content produced from the current user
                        // prompt. Do not replace it with a generic file template.
                        content: existingContent,
                    },
                };
                continue;
            }
    
            const existingKeys = new Set(nextTasks.map((task) => task.nodeKey));
            const baseKey = `create_desktop_${path.basename(fileName).replace(/[^A-Za-z0-9]+/g, '_').toLowerCase()}`;
            let nodeKey = baseKey;
            let suffix = 2;
            while (existingKeys.has(nodeKey)) {
                nodeKey = `${baseKey}_${suffix}`;
                suffix += 1;
            }
    
            nextTasks.push({
                nodeKey,
                title: `Create Desktop file ${fileName}`,
                instruction: directoryPath
                    ? `Create ${fileName} inside the Desktop directory ${directoryPath}.`
                    : `Create ${fileName} directly on the local Desktop.`,
                dependencies: directoryTask ? [directoryTask.nodeKey] : [],
                assignedTool: 'fileManager',
                toolInput: {
                    action: DESKTOP_FILE_ACTION,
                    mode: 'create',
                    path: directoryPath ? `${directoryPath}/${fileName}` : fileName,
                    // Missing source content is left empty rather than filled with
                    // static Java/JSON/JS/Markdown boilerplate.
                    content: '',
                },
            });
        }
    
        return nextTasks;
    };
    
    const isVueProjectSetupRequest = (goalPrompt) => {
        if (!LOCAL_DESKTOP_OUTPUT_ENABLED) {
            return false;
        }
    
        if (isExplicitExistingProjectUpdateRequest(goalPrompt)) {
            return false;
        }
    
        const text = String(goalPrompt || '');
        const mentionsVue = /\bvue(?:\.js)?\b|\bvue\s*3\b|\bvue3\b/i.test(text);
        const mentionsProject = /\b(?:project|app|application|starter|template)\b/i.test(text);
        const requestsSetup = /\b(?:setup|set\s+up|scaffold|initialize|init|create|generate|start|build)\b/i.test(text);
    
        return mentionsVue
            && mentionsProject
            && requestsSetup
            && /\bdesktop\b/i.test(text);
    };
    
    const isPhpProjectSetupRequest = (goalPrompt) => {
        if (!LOCAL_DESKTOP_OUTPUT_ENABLED) {
            return false;
        }

        const text = String(goalPrompt || '');
        const mentionsPhp = /\bphp(?:\s*8(?:\+|\s*\.\s*\d+)?)?\b|\.php\b|\bpdo\b|\bxampp\b/i.test(text);
        const mentionsNodeRuntime = /\bnode(?:\.js|\s*js)?\b|\bexpress(?:\.js)?\b|\bnpm\b|\bpackage\.json\b|\bcommonjs\b/i.test(text);
        const mentionsProject = /\b(?:project|website|web\s*site|app|application|system|backend|store|e-commerce)\b/i.test(text);
        const requestsSetup = /\b(?:setup|set\s+up|scaffold|initialize|init|create|generate|build|develop|update|modify|edit|repair|fix|refactor)\b/i.test(text);

        return mentionsPhp && mentionsProject && requestsSetup && !mentionsNodeRuntime;
    };

    const isNodeProjectSetupRequest = (goalPrompt) => {
        if (!LOCAL_DESKTOP_OUTPUT_ENABLED) {
            return false;
        }
    
        if (isRuntimeCrashOrErrorReport(goalPrompt)) {
            return false;
        }
    
        if (isExplicitExistingProjectUpdateRequest(goalPrompt)) {
            return false;
        }

        // An explicit PHP/PDO/XAMPP request owns the runtime choice. Do not
        // infer Node.js from generic words such as "routes" or "controllers".
        if (isPhpProjectSetupRequest(goalPrompt)) {
            return false;
        }
    
        const text = String(goalPrompt || '');
        const mentionsNode = /\bnode(?:\.js|\s*js)?\b/i.test(text);
        const mentionsProject = /\b(?:project|app|application|starter|template)\b/i.test(text);
        const requestsSetup = /\b(?:setup|set\s+up|scaffold|initialize|init|create|generate|start)\b/i.test(text);
        const mentionsArchitecture = /\b(?:mvc|model[-\s]*view[-\s]*controller|service\s+pattern|service\s+layer|controller|model|route|routes)\b/i.test(text);
        const mentionsDesktop = /\bdesk(?:top|spto|stop)\b/i.test(text);
    
        return mentionsDesktop
            && mentionsProject
            && (mentionsNode || mentionsArchitecture)
            && (requestsSetup || mentionsArchitecture);
    };
    
    const isIdempotentDesktopSetupRequest = (goalPrompt) => {
        if (!LOCAL_DESKTOP_OUTPUT_ENABLED) {
            return false;
        }
    
        const text = String(goalPrompt || '');
        const mentionsDesktop = /\bdesk(?:top|spto|stop)\b/i.test(text) || LOCAL_DESKTOP_OUTPUT_ENABLED;
        const requestsSetup = /\b(?:setup|set\s+up|scaffold|initialize|init|create|generate|build|install)\b/i.test(text);
        const mentionsProject = /\b(?:project|app|application|system|service|api|backend|frontend|website)\b/i.test(text);
        const explicitlyChangesExistingFiles = /\b(?:overwrite|replace|update|modify|edit|rewrite)\b/i.test(text);
        const explicitlyPreservesExistingFiles = /\b(?:do\s+not|don't|dont|never|without)\b[\s\S]{0,32}\b(?:overwrite|replace|update|modify|edit|rewrite)\b/i.test(text);
    
        return mentionsDesktop
            && requestsSetup
            && mentionsProject
            && (!explicitlyChangesExistingFiles || explicitlyPreservesExistingFiles);
    };
    
    const normalizeIdempotentDesktopSetupTasks = (tasks, goalPrompt) => {
        if (!isIdempotentDesktopSetupRequest(goalPrompt)) {
            return tasks;
        }
    
        return tasks.map((task) => {
            const tool = String(task.assignedTool || '').trim().toLowerCase();
            const action = String(task.toolInput?.action || '').trim().toLowerCase();
            const isFileManager = tool === 'filemanager' || tool === 'file_manager';
            const isCreateFileAction = new Set([
                'create',
                'createfile',
                'create_file',
                'createfiles',
                'create_files',
                'createdesktopfile',
                'create_desktop_file',
                'createdesktopfiles',
                'create_desktop_files',
            ]).has(action);
    
            if (!isFileManager || !isCreateFileAction) {
                const command = String(task.toolInput?.command || '').trim();
                const cwd = String(task.toolInput?.cwd || '').trim().replace(/\\/g, '/');
                const isViteScaffold = task.assignedTool === 'executeCommand'
                    && /^npm\s+create\s+vite(?:@[^\s]+)?\s+\.\s+--\s+--template\s+vue\s*$/i.test(command)
                    && task.toolInput?.desktop === true
                    && /^(?:Desktop\/)?[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/i.test(cwd);
    
                if (isViteScaffold) {
                    const projectPath = cwd.replace(/^Desktop\//i, '').replace(/\/+$/, '');
                    const packageJsonPath = path.join(os.homedir(), 'Desktop', projectPath, 'package.json');
                    if (fsSync.existsSync(packageJsonPath)) {
                        return {
                            ...task,
                            title: 'Reuse existing Vue 3 Vite project',
                            instruction: `Reuse the existing Vue 3 project in ${projectPath}; it was partially scaffolded by an earlier run.`,
                            assignedTool: 'fileManager',
                            toolInput: {
                                action: 'readDesktopFile',
                                path: `${projectPath}/package.json`,
                                desktop: true,
                            },
                        };
                    }
                }
    
                return task;
            }
    
            const mode = String(task.toolInput?.mode || '').trim().toLowerCase();
            if (task.toolInput?.overwrite === true || ['write', 'update', 'append'].includes(mode)) {
                return task;
            }
    
            return {
                ...task,
                toolInput: {
                    ...task.toolInput,
                    ifExists: 'skip',
                },
            };
        });
    };
    
    const isExplicitExistingProjectUpdateRequest = (goalPrompt) => {
        const text = String(goalPrompt || '');
        if (isRuntimeCrashOrErrorReport(text)) {
            return true;
        }
        const userGoal = getUserGoalText(text);
        const hasFollowUpContext = /\[Follow-up execution context:\s*(?:continue working in the existing local|Target local folder is\s+"Desktop[\\/])/i.test(text);
        const hasFollowUpIntent = /\b(?:add|install|configure|fix|repair|debug|patch|update|modify|edit|extend|refactor|build|create|generate|scaffold)\b/i.test(userGoal);
        if (hasFollowUpContext && hasFollowUpIntent) {
            return true;
        }
    
        const hasUpdateIntent = /\b(?:update|modify|edit|rewrite|refactor|replace|overwrite|fix|repair)\b/i.test(text);
        const targetsExistingWork = /\b(?:existing|current|already[-\s]?created|present)\b[\s\S]{0,80}\b(?:project|app(?:lication)?|file|component|codebase|source)\b/i.test(text)
            || /\b(?:project|app(?:lication)?|file|component|codebase|source)\b[\s\S]{0,80}\b(?:existing|current|already[-\s]?created|present)\b/i.test(text);
        const hasProjectTarget = /\b(?:project|app(?:lication)?|file|files|component|components|codebase|source|bug|issue|site|url)\b/i.test(text);
        const negatesUpdate = /\b(?:do\s+not|don't|dont|never|without)\b[\s\S]{0,32}\b(?:overwrite|replace|update|modify|edit|rewrite)\b/i.test(text);
    
        return hasUpdateIntent
            && hasProjectTarget
            && (targetsExistingWork || /\b(?:update|modify|edit|rewrite|refactor|fix|repair)\b[\s\S]{0,60}\b(?:project|app(?:lication)?|file|component|codebase|source|bug|issue|site|url)\b/i.test(text))
            && !negatesUpdate;
    };
    
    const hasGeneratedFileContent = (value) => {
        if (typeof value === 'string') {
            return value.trim().length > 0;
        }
    
        return value !== undefined && value !== null;
    };
    
    const normalizeExistingProjectUpdateTasks = (tasks, goalPrompt) => {
        if (!isExplicitExistingProjectUpdateRequest(goalPrompt)) {
            return tasks;
        }
    
        return tasks.map((task) => {
            const tool = String(task.assignedTool || '').trim().toLowerCase();
            const action = String(task.toolInput?.action || '').trim().toLowerCase();
    
            if (tool !== 'filemanager' && tool !== 'file_manager') {
                return task;
            }
    
            if (String(task.toolInput?.ifExists || '').trim().toLowerCase() === 'skip') {
                return task;
            }
    
            if (action === 'createfiles' || action === 'create_files'
                || action === 'createdesktopfiles' || action === 'create_desktop_files') {
                const files = Array.isArray(task.toolInput?.files)
                    ? task.toolInput.files
                    : task.toolInput?.files && typeof task.toolInput.files === 'object'
                        ? Object.entries(task.toolInput.files).map(([filePath, content]) => ({path: filePath, content}))
                        : [];
    
                if (!files.length) {
                    return task;
                }
    
                return {
                    ...task,
                    toolInput: {
                        ...task.toolInput,
                        files: files.map((file) => ({
                            ...file,
                            mode: hasGeneratedFileContent(file?.content) ? 'update' : 'skip',
                        })),
                    },
                };
            }
    
            if (action === 'createdesktopfile' || action === 'create_desktop_file') {
                if (!hasGeneratedFileContent(task.toolInput?.content)) {
                    return {
                        ...task,
                        toolInput: {
                            ...task.toolInput,
                            ifExists: 'skip',
                        },
                    };
                }
    
                return {
                    ...task,
                    toolInput: {
                        ...task.toolInput,
                        mode: 'update',
                    },
                };
            }
    
            if (['create', 'createfile', 'create_file'].includes(action)) {
                if (!hasGeneratedFileContent(task.toolInput?.content)) {
                    return {
                        ...task,
                        toolInput: {
                            ...task.toolInput,
                            ifExists: 'skip',
                        },
                    };
                }
    
                return {
                    ...task,
                    toolInput: {
                        ...task.toolInput,
                        action: 'update',
                    },
                };
            }
    
            return task;
        });
    };
    
    const ensureRequestedArchitectureDirectories = (tasks, goalPrompt) => {
        const userGoal = getUserGoalText(goalPrompt);
        const mentionsMvc = /\b(?:mvc|model[-\s]*view[-\s]*controller)\b/i.test(userGoal);
        const mentionsServiceLayer = /\bservice(?:s|\s+layer|\s+pattern)?\b/i.test(userGoal);
        const requestsChange = /\b(?:add|create|build|generate|setup|set\s+up|initialize|scaffold|implement|configure)\b/i.test(userGoal);
        const isDesktopProjectRequest = /\b(?:desktop|project|app(?:lication)?|folder|directory)\b/i.test(
            `${userGoal} ${goalPrompt || ''}`,
        );
    
        if ((!mentionsMvc && !mentionsServiceLayer)
            || !requestsChange
            || !isDesktopProjectRequest) {
            return tasks;
        }
    
        const directoryTasks = tasks.filter((task) => {
            const action = String(task.toolInput?.action || '').trim().toLowerCase();
            return action === 'createdirectory'
                || action === 'create_directory'
                || action === 'createdesktopdirectory'
                || action === 'create_desktop_directory';
        });
    
        const taskDirectoryPaths = directoryTasks
            .map((task) => cleanRelativeDirectoryPath(task.toolInput?.path))
            .filter(Boolean);
        const inferredPath = cleanRelativeDirectoryPath(
            inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt),
        );
        const firstTaskPath = taskDirectoryPaths[0] || '';
        const projectPath = inferredPath
            ? inferredPath.split('/')[0]
            : firstTaskPath.split('/')[0];
    
        if (!projectPath) {
            return tasks;
        }
    
        const projectPrefix = `${projectPath}/`;
        const knownPaths = new Set(taskDirectoryPaths);
        const architectureBase = taskDirectoryPaths.find((directoryPath) => (
            directoryPath === `${projectPath}/src`
            || directoryPath === `${projectPath}/app`
        )) || projectPath;
    
        // MVC + Service means the four conventional application boundaries. Only
        // add directories named by the requested architecture; feature files and
        // unrelated folders still come from the planner's user-specific plan.
        const requestedDirectories = [
            ...(mentionsMvc ? ['controllers', 'models', 'views'] : []),
            ...(mentionsServiceLayer ? ['services'] : []),
        ];
    
        const isExistingProjectUpdate = isExplicitExistingProjectUpdateRequest(goalPrompt);
        const useDesktopPaths = isExistingProjectUpdate || isNodeProjectSetupRequest(goalPrompt);
        let nextTasks = [...tasks];
    
        let rootTask = directoryTasks.find((task) => (
            cleanRelativeDirectoryPath(task.toolInput?.path) === projectPath
        ));
    
        if (!rootTask && useDesktopPaths) {
            rootTask = {
                nodeKey: getUniqueNodeKey(nextTasks, 'ensure_desktop_project_directory'),
                title: `Ensure Desktop directory ${projectPath}`,
                instruction: `Ensure the existing project directory ${projectPath} is available on the local Desktop.`,
                dependencies: [],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopDirectory',
                    path: projectPath,
                },
            };
            nextTasks.unshift(rootTask);
            knownPaths.add(projectPath);
        }
    
        const baseTask = directoryTasks.find((task) => (
            cleanRelativeDirectoryPath(task.toolInput?.path) === architectureBase
        ));
        if (baseTask) {
            knownPaths.add(architectureBase);
        }
    
        if (!knownPaths.has(architectureBase)) {
            const baseNodeKey = getUniqueNodeKey(nextTasks, 'create_architecture_directory');
            const createdBaseTask = {
                nodeKey: baseNodeKey,
                title: `Create architecture directory ${architectureBase}`,
                instruction: `Create the architecture directory ${architectureBase}.`,
                dependencies: rootTask ? [rootTask.nodeKey] : [],
                assignedTool: 'fileManager',
                toolInput: {
                    action: useDesktopPaths ? 'createDesktopDirectory' : 'createDirectory',
                    path: architectureBase,
                },
            };
            nextTasks.push(createdBaseTask);
            knownPaths.add(architectureBase);
        }
    
        const parentTask = nextTasks.find((task) => (
            cleanRelativeDirectoryPath(task.toolInput?.path) === architectureBase
        ));
    
        for (const directoryName of [...new Set(requestedDirectories)]) {
            const directoryPath = `${architectureBase}/${directoryName}`;
            if (knownPaths.has(directoryPath)) {
                continue;
            }
    
            nextTasks.push({
                nodeKey: getUniqueNodeKey(nextTasks, `create_${directoryName}_directory`),
                title: `Create ${directoryName} directory`,
                instruction: `Create the ${directoryName} directory inside ${architectureBase}.`,
                dependencies: parentTask ? [parentTask.nodeKey] : (rootTask ? [rootTask.nodeKey] : []),
                assignedTool: 'fileManager',
                toolInput: {
                    action: useDesktopPaths ? 'createDesktopDirectory' : 'createDirectory',
                    path: directoryPath,
                },
            });
            knownPaths.add(directoryPath);
        }
    
        if (useDesktopPaths) {
            const removedExportKeys = new Set(
                nextTasks
                    .filter((task) => {
                        const action = String(task.toolInput?.action || '').trim().toLowerCase();
                        return action === 'exportworkspacetodesktop'
                            || action === 'export_workspace_to_desktop';
                    })
                    .map((task) => task.nodeKey),
            );
    
            if (removedExportKeys.size) {
                nextTasks = nextTasks
                    .filter((task) => !removedExportKeys.has(task.nodeKey))
                    .map((task) => ({
                        ...task,
                        dependencies: (task.dependencies || [])
                            .filter((dependency) => !removedExportKeys.has(dependency)),
                    }));
            }
        }
    
        // A path such as `Testing-Product/src` belongs under the project root,
        // never beside it. Ensure the parent project task is also respected by
        // the DAG so nested folders cannot run before the requested project root.
        return nextTasks.map((task) => {
            const pathValue = cleanRelativeDirectoryPath(task.toolInput?.path);
            if (!rootTask
                || !pathValue
                || pathValue === projectPath
                || !pathValue.startsWith(projectPrefix)
                || task.nodeKey === rootTask.nodeKey) {
                return task;
            }
    
            return {
                ...task,
                dependencies: [...new Set([...(task.dependencies || []), rootTask.nodeKey])],
            };
        });
    };
    
    
    const normalizeDynamicNodeDesktopTasks = (tasks, goalPrompt, requestedDirectoryPath) => {
        const directoryPath = cleanRelativeDirectoryPath(requestedDirectoryPath);
        if (!directoryPath) {
            return tasks;
        }
    
        const normalizeDesktopCommandCwd = (value) => {
            const requestedCwd = cleanRelativeDirectoryPath(value);
            if (!requestedCwd || requestedCwd === '.' || requestedCwd === './') {
                return directoryPath;
            }
    
            if (requestedCwd === directoryPath || requestedCwd.startsWith(`${directoryPath}/`)) {
                return requestedCwd;
            }
    
            return `${directoryPath}/${requestedCwd}`;
        };
    
        const isDirectoryAction = (action) => DIRECTORY_ACTIONS.has(action)
            || action === 'createdesktopdirectory'
            || action === 'create_desktop_directory';
        const isFileAction = (action) => FILE_WRITE_ACTIONS.has(action)
            || action === 'createdesktopfile'
            || action === 'create_desktop_file'
            || action === 'createdesktopfiles'
            || action === 'create_desktop_files';
        const sourceDirectories = inferProjectSourceDirectories(tasks, directoryPath);
        const prefixFilePath = (filePath, task) => normalizeNodeProjectFilePath(
            filePath,
            task,
            directoryPath,
        );
    
        let nextTasks = tasks.map((task) => {
            const action = String(task.toolInput?.action || '').trim().toLowerCase();
            const tool = String(task.assignedTool || '').trim().toLowerCase();
    
            if (isDirectoryAction(action)) {
                const normalizedDirectoryPath = normalizeNodeProjectDirectoryPath(
                    task.toolInput?.path,
                    directoryPath,
                    sourceDirectories,
                ) || directoryPath;
    
                return {
                    ...task,
                    assignedTool: 'fileManager',
                    toolInput: {
                        ...task.toolInput,
                        action: 'createDesktopDirectory',
                        path: normalizedDirectoryPath,
                    },
                };
            }
    
            if ((tool === 'filemanager' || tool === 'file_manager') && isFileAction(action)) {
                const files = Array.isArray(task.toolInput?.files)
                    ? task.toolInput.files
                    : task.toolInput?.files && typeof task.toolInput.files === 'object'
                        ? Object.entries(task.toolInput.files).map(([filePath, content]) => ({path: filePath, content}))
                        : null;
    
                if (files) {
                    const normalizedFiles = files
                        .map((file) => {
                            const filePath = prefixFilePath(file?.path || file?.fileName, task);
                            return filePath ? {...file, path: filePath} : null;
                        })
                        .filter(Boolean);
    
                    if (!normalizedFiles.length) {
                        throw new Error(
                            `The planner generated a Desktop file task without valid file paths inside ${directoryPath}. Regenerate the plan with one path per file.`,
                        );
                    }
    
                    return {
                        ...task,
                        assignedTool: 'fileManager',
                        toolInput: {
                            ...task.toolInput,
                            action: 'createDesktopFiles',
                            files: normalizedFiles,
                        },
                    };
                }
    
                const filePath = prefixFilePath(task.toolInput?.path, task);
                if (filePath) {
                    if (filePath === directoryPath) {
                        throw new Error(
                            `The planner targeted the project directory ${directoryPath} as a file. Regenerate the plan with an actual filename.`,
                        );
                    }
    
                    return {
                        ...task,
                        assignedTool: 'fileManager',
                        toolInput: {
                            ...task.toolInput,
                            action: 'createDesktopFile',
                            path: filePath,
                        },
                    };
                }
            }
    
            if (tool === 'executecommand' || tool === 'execute_command') {
                return {
                    ...task,
                    assignedTool: 'executeCommand',
                    toolInput: {
                        ...task.toolInput,
                        // Never allow `cwd: "."` to resolve to the Desktop root.
                        // Every project command must run inside the requested
                        // project folder or one of its explicit subdirectories.
                        cwd: normalizeDesktopCommandCwd(
                            task.toolInput?.cwd || task.toolInput?.workingDirectory,
                        ),
                        desktop: true,
                    },
                };
            }
    
            return task;
        });
    
        // A malformed plan often contains both `Rent-Room/src` and the same
        // directory under an accidental nested path. Keep one canonical task and
        // redirect dependants instead of creating duplicate empty folders.
        nextTasks = deduplicateProjectDirectoryTasks(nextTasks, isDirectoryAction);
    
        let directoryTask = nextTasks.find((task) => {
            const action = String(task.toolInput?.action || '').trim().toLowerCase();
            return isDirectoryAction(action);
        });
    
        if (!directoryTask) {
            const existingKeys = new Set(nextTasks.map((task) => task.nodeKey));
            let nodeKey = 'create_node_desktop_directory';
            let suffix = 2;
            while (existingKeys.has(nodeKey)) {
                nodeKey = 'create_node_desktop_directory_' + suffix;
                suffix += 1;
            }
    
            directoryTask = {
                nodeKey,
                title: 'Create Desktop directory ' + directoryPath,
                instruction: 'Create the requested project directory ' + directoryPath + ' on the local Desktop.',
                dependencies: [],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopDirectory',
                    path: directoryPath,
                },
            };
            nextTasks = [directoryTask, ...nextTasks];
        }
    
        nextTasks = nextTasks.map((task) => {
            const action = String(task.toolInput?.action || '').trim().toLowerCase();
            if (task.nodeKey === directoryTask.nodeKey || !isFileAction(action)) {
                return task;
            }
    
            return {
                ...task,
                dependencies: [...new Set([...(task.dependencies || []), directoryTask.nodeKey])],
            };
        });
    
        // Package-manager tasks must never race the package.json write. The
        // planner can return both tasks with only the project directory as their
        // dependency, which lets `npm install` start while package.json is still
        // being created. Add a dynamic package file when it is missing and make
        // every package operation depend on the task that writes it.
        const getFileEntries = (task) => {
            if (Array.isArray(task.toolInput?.files)) {
                return task.toolInput.files.map((file) => ({
                    path: file?.path || file?.fileName,
                }));
            }
            if (task.toolInput?.files && typeof task.toolInput.files === 'object') {
                return Object.keys(task.toolInput.files).map((filePath) => ({path: filePath}));
            }
            return task.toolInput?.path ? [{path: task.toolInput.path}] : [];
        };
    
        const packageTask = nextTasks.find((task) => {
            const action = String(task.toolInput?.action || '').trim().toLowerCase();
            if (!isFileAction(action)) return false;
            return getFileEntries(task).some((entry) => {
                const normalizedPath = cleanRelativeDirectoryPath(entry.path);
                return normalizedPath
                    && normalizedPath.toLowerCase() === `${directoryPath.toLowerCase()}/package.json`;
            });
        }) || (() => {
            const createdTask = {
                nodeKey: getUniqueNodeKey(nextTasks, 'create_package_json'),
                title: 'Create package.json',
                instruction: `Create package.json inside Desktop/${directoryPath} before installing dependencies.`,
                dependencies: [directoryTask.nodeKey],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopFile',
                    mode: 'create',
                    path: `${directoryPath}/package.json`,
                    content: generateDynamicProductionCode(`${directoryPath}/package.json`, goalPrompt, directoryPath),
                },
            };
            nextTasks.push(createdTask);
            return createdTask;
        })();
    
        const packageCommandPattern = /^(?:npm|pnpm|yarn|bun)\s+(?:install|i|ci|run|exec|pkg|add|remove|uninstall|update)\b/i;
        nextTasks = nextTasks.map((task) => {
            const tool = String(task.assignedTool || '').trim().toLowerCase();
            const command = String(task.toolInput?.command || '').trim();
            if (!['executecommand', 'execute_command'].includes(tool)
                || !packageCommandPattern.test(command)
                || task.nodeKey === packageTask.nodeKey) {
                return task;
            }
    
            return {
                ...task,
                dependencies: [...new Set([...(task.dependencies || []), packageTask.nodeKey])],
            };
        });
    
        const explicitNodeRequest = /\bnode(?:\.js|\s*js)?\b/i.test(String(goalPrompt || ''));
        const explicitPhpRequest = /\bphp\b/i.test(String(goalPrompt || ''));
        if (explicitNodeRequest && !explicitPhpRequest) {
            const phpTask = nextTasks.find((task) => /\.php\b/i.test(JSON.stringify(task)));
            if (phpTask) {
                throw new Error('The planner generated PHP files for a Node.js request. Regenerate the files using the runtime and filenames from the user prompt.');
            }
        }
    
        return nextTasks;
    };
    
    const ensureNodeDesktopProjectTasks = (tasks, goalPrompt) => {
        if (!isNodeProjectSetupRequest(goalPrompt)) {
            return tasks;
        }
    
        const requestedDirectoryPath = cleanRelativeDirectoryPath(
            inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt),
        );
    
        if (!requestedDirectoryPath) {
            return tasks;
        }
    
        return normalizeDynamicNodeDesktopTasks(tasks, goalPrompt, requestedDirectoryPath);
    
    };
    
    const getProjectFileEntries = (task) => {
        const action = String(task.toolInput?.action || '').trim().toLowerCase();
        const isFileAction = FILE_WRITE_ACTIONS.has(action)
            || action === 'createdesktopfile'
            || action === 'create_desktop_file'
            || action === 'createdesktopfiles'
            || action === 'create_desktop_files';
    
        if (!isFileAction) {
            return [];
        }
    
        if (Array.isArray(task.toolInput?.files)) {
            return task.toolInput.files
                .map((file, index) => ({
                    path: file?.path || file?.fileName,
                    content: file?.content,
                    index,
                }))
                .filter((file) => file.path);
        }
    
        if (task.toolInput?.files && typeof task.toolInput.files === 'object') {
            return Object.entries(task.toolInput.files).map(([filePath, content], index) => ({
                path: filePath,
                content,
                index,
            }));
        }
    
        return task.toolInput?.path
            || task.toolInput?.fileName
            ? [{
                path: task.toolInput.path || task.toolInput.fileName,
                content: task.toolInput.content,
            }]
            : [];
    };
    
    const ensureExplicitProjectTreeDirectories = (tasks, goalPrompt) => {
        if (!isNodeProjectSetupRequest(goalPrompt)) {
            return tasks;
        }
    
        const layout = extractProjectTreeLayout(goalPrompt);
        if (!layout.files.length && !layout.directories.length) {
            return tasks;
        }
    
        const projectRoot = cleanRelativeDirectoryPath(
            inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt),
        );
        if (!projectRoot) {
            return tasks;
        }
    
        const isDirectoryAction = (action) => DIRECTORY_ACTIONS.has(action)
            || action === 'createdesktopdirectory'
            || action === 'create_desktop_directory';
        const nextTasks = [...tasks];
        const directoryTasks = new Map();
    
        for (const task of nextTasks) {
            const action = String(task.toolInput?.action || '').trim().toLowerCase();
            if (!isDirectoryAction(action)) {
                continue;
            }
    
            const directoryPath = canonicalizeProjectPath(task.toolInput?.path, projectRoot)
                || cleanRelativeDirectoryPath(task.toolInput?.path);
            if (directoryPath) {
                directoryTasks.set(directoryPath, task);
            }
        }
    
        const addDirectoryTask = (directoryPath, parentTask) => {
            const existingTask = directoryTasks.get(directoryPath);
            if (existingTask) {
                return existingTask;
            }
    
            const task = {
                nodeKey: getUniqueNodeKey(nextTasks, `create_${directoryPath.replace(/[^A-Za-z0-9]+/g, '_').toLowerCase()}_directory`),
                title: `Create Desktop directory ${directoryPath}`,
                instruction: `Create the requested directory ${directoryPath} on the local Desktop.`,
                dependencies: parentTask ? [parentTask.nodeKey] : [],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopDirectory',
                    path: directoryPath,
                },
            };
    
            nextTasks.push(task);
            directoryTasks.set(directoryPath, task);
            return task;
        };
    
        const rootTask = addDirectoryTask(projectRoot, null);
        const requestedDirectories = [...new Set(layout.directories)]
            .map((relativePath) => canonicalizeProjectPath(relativePath, projectRoot))
            .filter(Boolean)
            .sort((left, right) => left.split('/').length - right.split('/').length);
    
        for (const directoryPath of requestedDirectories) {
            const parentPath = directoryPath.slice(0, directoryPath.lastIndexOf('/')) || projectRoot;
            const parentTask = directoryTasks.get(parentPath) || rootTask;
            addDirectoryTask(directoryPath, parentTask);
        }
    
        const requestedDirectoryPaths = new Set([
            projectRoot,
            ...requestedDirectories,
        ].map((directoryPath) => directoryPath.toLowerCase()));
        const requestedFileMap = new Map();
        for (const relativePath of layout.files) {
            const canonicalFile = canonicalizeProjectPath(relativePath, projectRoot);
            if (canonicalFile) {
                requestedFileMap.set(canonicalFile.toLowerCase(), canonicalFile);
            }
        }
        const requestedFilePaths = new Set(requestedFileMap.keys());
        const requestedFileByBasename = new Map();
        for (const [lowerPath, canonicalFile] of requestedFileMap.entries()) {
            const fileName = path.basename(lowerPath);
            if (requestedFileByBasename.has(fileName)) {
                requestedFileByBasename.set(fileName, null);
            } else {
                requestedFileByBasename.set(fileName, canonicalFile);
            }
        }
    
        const removedDirectoryKeys = new Set();
        const filteredTasks = nextTasks.filter((task) => {
            const action = String(task.toolInput?.action || '').trim().toLowerCase();
            if (!isDirectoryAction(action)) {
                return true;
            }
    
            const canonicalPath = canonicalizeProjectPath(task.toolInput?.path, projectRoot);
            if (!canonicalPath || !canonicalPath.toLowerCase().startsWith(`${projectRoot.toLowerCase()}/`)) {
                return true;
            }
    
            if (requestedDirectoryPaths.has(canonicalPath.toLowerCase())) {
                return true;
            }
    
            removedDirectoryKeys.add(task.nodeKey);
            return false;
        });
    
        const normalizedTasks = filteredTasks.map((task) => {
            const action = String(task.toolInput?.action || '').trim().toLowerCase();
            if (isDirectoryAction(action)) {
                const canonicalPath = canonicalizeProjectPath(task.toolInput?.path, projectRoot);
                if (canonicalPath && requestedDirectoryPaths.has(canonicalPath.toLowerCase())) {
                    return {
                        ...task,
                        assignedTool: 'fileManager',
                        toolInput: {
                            ...task.toolInput,
                            action: 'createDesktopDirectory',
                            path: canonicalPath,
                        },
                    };
                }
            }
    
            const fileEntries = getProjectFileEntries(task);
            if (!fileEntries.length) {
                return task;
            }
    
            const remapFilePath = (filePath) => {
                const canonicalPath = canonicalizeProjectPath(filePath, projectRoot);
                if (!canonicalPath) {
                    return filePath;
                }
    
                const lowerPath = canonicalPath.toLowerCase();
                if (requestedFilePaths.has(lowerPath)) {
                    return requestedFileMap.get(lowerPath) || canonicalPath;
                }
    
                const basenameMatch = requestedFileByBasename.get(path.basename(lowerPath));
                return basenameMatch || filePath;
            };
    
            if (Array.isArray(task.toolInput?.files)) {
                return {
                    ...task,
                    toolInput: {
                        ...task.toolInput,
                        files: task.toolInput.files.map((file) => ({
                            ...file,
                            path: remapFilePath(file?.path || file?.fileName),
                        })),
                    },
                };
            }
    
            if (task.toolInput?.files && typeof task.toolInput.files === 'object') {
                return {
                    ...task,
                    toolInput: {
                        ...task.toolInput,
                        files: Object.fromEntries(Object.entries(task.toolInput.files).map(([filePath, content]) => (
                            [remapFilePath(filePath), content]
                        ))),
                    },
                };
            }
    
            return {
                ...task,
                toolInput: {
                    ...task.toolInput,
                    path: remapFilePath(task.toolInput.path),
                },
            };
        });
    
        const normalizedDirectoryTasks = new Map();
        for (const task of normalizedTasks) {
            const action = String(task.toolInput?.action || '').trim().toLowerCase();
            if (!isDirectoryAction(action)) {
                continue;
            }
    
            const directoryPath = cleanRelativeDirectoryPath(task.toolInput?.path);
            if (directoryPath) {
                normalizedDirectoryTasks.set(directoryPath.toLowerCase(), task);
            }
        }
    
        return normalizedTasks.map((task) => {
            const fileEntries = getProjectFileEntries(task);
            if (!fileEntries.length) {
                return {
                    ...task,
                    dependencies: (task.dependencies || [])
                        .filter((dependency) => !removedDirectoryKeys.has(dependency)),
                };
            }
    
            const fileDependencies = fileEntries
                .map((entry) => cleanRelativeFilePath(entry.path))
                .filter(Boolean)
                .map((filePath) => {
                    const canonicalPath = canonicalizeProjectPath(filePath, projectRoot);
                    if (!canonicalPath) {
                        return null;
                    }
    
                    const parentPath = canonicalPath.slice(0, canonicalPath.lastIndexOf('/')) || projectRoot;
                    return normalizedDirectoryTasks.get(parentPath.toLowerCase())?.nodeKey || rootTask.nodeKey;
                })
                .filter(Boolean);
    
            return {
                ...task,
                dependencies: [...new Set([...(task.dependencies || [])
                    .filter((dependency) => !removedDirectoryKeys.has(dependency)), ...fileDependencies])]
                    .filter((dependency) => dependency !== task.nodeKey),
            };
        });
    };
    
    const isVueScaffoldTask = (task) => {
        const toolInput = task.toolInput || {};
        const text = `${task.title || ''} ${task.instruction || ''} ${toolInput.command || ''}`;
    
        return /(?:npm\s+(?:create|init)\s+vite|npx\s+create-vite|create-vue)/i.test(text)
            || (/(?:vue|vite)/i.test(text)
                && /\b(?:setup|set\s+up|scaffold|initialize|init|create|generate)\b/i.test(text)
                && /\b(?:project|app|application|starter)\b/i.test(text));
    };
    
    const isVueInstallTask = (task) => {
        const toolInput = task.toolInput || {};
        const text = `${task.title || ''} ${task.instruction || ''} ${toolInput.command || ''}`;
    
        return /\b(?:npm|pnpm|yarn|bun)\s+install\b/i.test(text)
            || (/(?:vue|vite)/i.test(text)
                && /\b(?:install|dependencies|packages)\b/i.test(text));
    };
    
    const isExplicitBuildRequest = (goalPrompt) => {
        const text = String(goalPrompt || '');
        return /\b(?:build|compile|production\s+build)\b/i.test(text)
            && /\b(?:run|execute|verify|check|test|project|application|app|setup|set\s+up|create|generate)\b/i.test(text);
    };
    
    const getUniqueNodeKey = (tasks, baseKey) => {
        const existingKeys = new Set(tasks.map((task) => task.nodeKey));
        let nodeKey = baseKey;
        let suffix = 2;
    
        while (existingKeys.has(nodeKey)) {
            nodeKey = `${baseKey}_${suffix}`;
            suffix += 1;
        }
    
        return nodeKey;
    };
    
    // The command executor intentionally runs without a shell, so a planner
    // command must contain exactly one executable invocation. Expand the safe,
    // sequential `&&` form into dependent tasks before persistence.
    const splitSequentialCommand = (command) => {
        if (typeof command !== 'string' || !command.includes('&&')) {
            return null;
        }
    
        const parts = [];
        let current = '';
        let quote = null;
        let escaped = false;
    
        for (let index = 0; index < command.length; index += 1) {
            const character = command[index];
    
            if (escaped) {
                current += character;
                escaped = false;
                continue;
            }
    
            if (character === '\\' && quote !== "'") {
                current += character;
                escaped = true;
                continue;
            }
    
            if ((character === '"' || character === "'") && (!quote || quote === character)) {
                quote = quote ? null : character;
                current += character;
                continue;
            }
    
            if (!quote && character === '&' && command[index + 1] === '&') {
                const part = current.trim();
                if (!part) return null;
                parts.push(part);
                current = '';
                index += 1;
                continue;
            }
    
            current += character;
        }
    
        const finalPart = current.trim();
        if (!finalPart) return null;
        parts.push(finalPart);
    
        return parts.length > 1 ? parts : null;
    };
    
    const normalizeChainedCommandTasks = (tasks) => {
        if (!Array.isArray(tasks) || !tasks.length) {
            return tasks;
        }
    
        const usedKeys = new Set(tasks.map((task) => task.nodeKey));
        const replacements = new Map();
        const internalDependencies = new Map();
        const expandedTasks = [];
    
        for (const task of tasks) {
            const commandParts = task.assignedTool === 'executeCommand'
                ? splitSequentialCommand(task.toolInput?.command)
                : null;
    
            if (!commandParts) {
                expandedTasks.push(task);
                continue;
            }
    
            let previousNodeKey = null;
            const expanded = commandParts.map((commandPart, index) => {
                let nodeKey = index === 0 ? task.nodeKey : `${task.nodeKey}_${index + 1}`;
    
                while (usedKeys.has(nodeKey) && nodeKey !== task.nodeKey) {
                    nodeKey = `${task.nodeKey}_${index + 1}_${usedKeys.size}`;
                }
                usedKeys.add(nodeKey);
    
                const dependencies = index === 0
                    ? [...task.dependencies]
                    : [...task.dependencies, previousNodeKey];
    
                const nextTask = {
                    ...task,
                    nodeKey,
                    title: commandParts.length > 1
                        ? `${task.title} (${index + 1}/${commandParts.length})`
                        : task.title,
                    instruction: commandParts.length > 1
                        ? `Run command ${index + 1} of ${commandParts.length}: ${commandPart}`
                        : task.instruction,
                    dependencies: [...new Set(dependencies.filter(Boolean))],
                    toolInput: {
                        ...task.toolInput,
                        command: commandPart,
                    },
                };
    
                internalDependencies.set(nodeKey, new Set(index === 0 ? [] : [previousNodeKey]));
                previousNodeKey = nodeKey;
                return nextTask;
            });
    
            replacements.set(task.nodeKey, previousNodeKey);
            expandedTasks.push(...expanded);
        }
    
        if (!replacements.size) {
            return expandedTasks;
        }
    
        return expandedTasks.map((task) => ({
            ...task,
            dependencies: [...new Set(task.dependencies
                .map((dependency) => internalDependencies.get(task.nodeKey)?.has(dependency)
                    ? dependency
                    : (replacements.get(dependency) || dependency))
                .filter((dependency) => dependency && dependency !== task.nodeKey))],
        }));
    };
    
    const normalizePackageJsonScriptTasks = (tasks) => {
        if (!Array.isArray(tasks) || !tasks.length) return tasks;
    
        return tasks.map((task) => {
            if (task.assignedTool !== 'executeCommand') return task;
            const command = String(task.toolInput?.command || '').trim();
    
            // Check if command is an inline Node script updating package.json (e.g. node -e "const fs = require('fs'); ...")
            const isNodeEvalPkgUpdate = /^node\s+(?:-e|--eval)\s+["'][\s\S]*package\.json[\s\S]*["']/i.test(command);
            if (!isNodeEvalPkgUpdate) return task;
    
            // Try extracting scripts configured in the command: e.g. start: 'node server.js', dev: 'node server.js'
            const scriptAssignments = [];
            const matches = [...command.matchAll(/(?:scripts\.)?([a-zA-Z0-9_-]+)\s*[:=]\s*['"]([^'"]+)['"]/g)];
            for (const match of matches) {
                const key = match[1];
                let val = match[2];
                if (['scripts', 'pkg', 'fs', 'null'].includes(key)) continue;
                val = val.replace(/\\"/g, '"').replace(/[;&|`]/g, '').trim();
                if (val) {
                    scriptAssignments.push(`scripts.${key}="${val}"`);
                }
            }
    
            if (scriptAssignments.length > 0) {
                const cleanCommand = `npm pkg set ${scriptAssignments.join(' ')}`;
                return {
                    ...task,
                    title: task.title || 'Configure package.json scripts',
                    instruction: 'Configure npm scripts in package.json',
                    toolInput: {
                        ...task.toolInput,
                        command: cleanCommand,
                    },
                };
            }
    
            return {
                ...task,
                title: task.title || 'Configure package.json scripts',
                instruction: 'Configure npm scripts in package.json',
                toolInput: {
                    ...task.toolInput,
                    command: 'npm pkg set scripts.start="node server.js" scripts.dev="node server.js"',
                },
            };
        });
    };
    
    const isExplicitLintRequest = (goalPrompt) => /\b(?:lint|linting|eslint|prettier)\b/i.test(String(goalPrompt || ''));
    
    const isProjectPreparationRequest = (goalPrompt) => {
        const userGoal = getUserGoalText(goalPrompt);
        const mentionsPreparation = /\b(?:clean|cleanup|clean-up|tidy|organize|prepare)\b/i.test(userGoal);
        const mentionsProject = /\b(?:project|codebase|repository|repo|workspace|application|app)\b/i.test(userGoal);
        const explicitlyRequestsVerification = /\b(?:build|compile|test|tests|lint|eslint|prettier|verify|check|run|start|serve|deploy|install)\b/i.test(userGoal);
    
        return mentionsPreparation
            && mentionsProject
            && !explicitlyRequestsVerification;
    };
    
    const isLintCommandTask = (task) => {
        if (String(task.assignedTool || '').trim() !== 'executeCommand') {
            return false;
        }
    
        const command = String(task.toolInput?.command || '').trim();
        return /\bnpm\s+(?:run\s+)?lint\b/i.test(command)
            || /\b(?:pnpm|yarn)\s+lint\b/i.test(command)
            || /\bbun\s+(?:run\s+)?lint\b/i.test(command)
            || /\b(?:npx\s+)?eslint(?:\s|$)/i.test(command);
    };
    
    const normalizePromptVerificationTasks = (tasks, goalPrompt) => {
        // A project setup prompt must not acquire an invented lint command. Keep it
        // only when the user explicitly requested linting/ESLint/Prettier.
        if (isExplicitLintRequest(goalPrompt)) {
            return tasks;
        }
    
        const removedKeys = new Set(
            tasks.filter(isLintCommandTask).map((task) => task.nodeKey),
        );
    
        if (!removedKeys.size) {
            return tasks;
        }
    
        return tasks
            .filter((task) => !removedKeys.has(task.nodeKey))
            .map((task) => ({
                ...task,
                dependencies: (task.dependencies || []).filter((dependency) => !removedKeys.has(dependency)),
            }));
    };
    
    const isUnrequestedVerificationTask = (task) => {
        const tool = String(task.assignedTool || '').trim().toLowerCase();
        const toolInput = task.toolInput || {};
        const command = String(toolInput.command || '').trim();
        const taskText = `${task.title || ''} ${task.instruction || ''} ${command}`;
    
        if (tool === 'executecommand' || tool === 'execute_command') {
            return /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:build|test|lint|typecheck)\b/i.test(command)
                || /\b(?:vite\s+build|eslint|prettier|tsc(?:\s|$))\b/i.test(command);
        }
    
        return /\b(?:production\s+build|build\s+verification|run\s+(?:the\s+)?tests?|lint(?:ing)?|type\s*check|code[-\s]quality\s+check|project\s+verification)\b/i.test(taskText);
    };
    
    const normalizeProjectPreparationTasks = (tasks, goalPrompt) => {
        if (!isProjectPreparationRequest(goalPrompt)) {
            return tasks;
        }
    
        const removedKeys = new Set(
            tasks.filter(isUnrequestedVerificationTask).map((task) => task.nodeKey),
        );
    
        const preparedTasks = tasks
            .filter((task) => !removedKeys.has(task.nodeKey))
            .map((task) => ({
                ...task,
                dependencies: (task.dependencies || []).filter((dependency) => !removedKeys.has(dependency)),
            }));
    
        if (preparedTasks.length > 0 || !removedKeys.size) {
            return preparedTasks;
        }
    
        const projectPath = inferExistingDesktopProjectPath(tasks, goalPrompt);
        if (!projectPath) {
            return [{
                nodeKey: getUniqueNodeKey([], 'inspect_project_before_cleanup'),
                title: 'Inspect the project before cleanup',
                instruction: 'Inspect the current project structure before cleanup. Do not create, overwrite, move, or delete files automatically.',
                dependencies: [],
                assignedTool: 'executeCommand',
                toolInput: {
                    command: 'pwd',
                },
            }];
        }
    
        return [{
            nodeKey: getUniqueNodeKey([], 'inspect_project_before_cleanup'),
            title: `Inspect Desktop project ${projectPath} before cleanup`,
            instruction: `Inspect the existing Desktop project ${projectPath} before cleanup. Do not create, overwrite, move, or delete files automatically.`,
            dependencies: [],
            assignedTool: 'fileManager',
            toolInput: {
                action: 'listDesktopDirectory',
                path: projectPath,
                allowMissing: false,
            },
        }];
    };
    
    const ensureVueDesktopProjectTasks = (tasks, goalPrompt) => {
        if (!isVueProjectSetupRequest(goalPrompt)) {
            return tasks;
        }
    
        const requestedDirectoryPath = cleanRelativeDirectoryPath(
            inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt),
        );
    
        if (!requestedDirectoryPath) {
            return tasks;
        }
    
        const nextTasks = [...tasks];
        let directoryTask = nextTasks.find((task) => (
            isDesktopDirectoryTask(task)
            && cleanRelativeDirectoryPath(task.toolInput?.path) === requestedDirectoryPath
        ));
    
        if (!directoryTask) {
            const existingDirectoryTask = nextTasks.find(isDesktopDirectoryTask);
    
            if (existingDirectoryTask) {
                const directoryIndex = nextTasks.indexOf(existingDirectoryTask);
                directoryTask = {
                    ...existingDirectoryTask,
                    title: `Create Desktop directory ${requestedDirectoryPath}`,
                    instruction: `Create a directory named ${requestedDirectoryPath} on the local Desktop.`,
                    dependencies: [],
                    assignedTool: 'fileManager',
                    toolInput: {
                        action: 'createDesktopDirectory',
                        path: requestedDirectoryPath,
                    },
                };
                nextTasks[directoryIndex] = directoryTask;
            } else {
                directoryTask = {
                    nodeKey: getUniqueNodeKey(nextTasks, 'create_desktop_directory'),
                    title: `Create Desktop directory ${requestedDirectoryPath}`,
                    instruction: `Create a directory named ${requestedDirectoryPath} on the local Desktop.`,
                    dependencies: [],
                    assignedTool: 'fileManager',
                    toolInput: {
                        action: 'createDesktopDirectory',
                        path: requestedDirectoryPath,
                    },
                };
                nextTasks.unshift(directoryTask);
            }
        }
    
        const scaffoldCommand = 'npm create vite@latest . -- --template vue';
        let scaffoldTask = nextTasks.find(isVueScaffoldTask);
    
        if (scaffoldTask) {
            const scaffoldIndex = nextTasks.indexOf(scaffoldTask);
            scaffoldTask = {
                ...scaffoldTask,
                title: 'Scaffold the latest Vue 3 project',
                instruction: `Create the latest Vue project inside the Desktop directory ${requestedDirectoryPath}.`,
                dependencies: [...new Set([...(scaffoldTask.dependencies || []), directoryTask.nodeKey])]
                    .filter((dependency) => dependency !== scaffoldTask.nodeKey),
                assignedTool: 'executeCommand',
                toolInput: {
                    command: scaffoldCommand,
                    cwd: requestedDirectoryPath,
                    desktop: true,
                },
            };
            nextTasks[scaffoldIndex] = scaffoldTask;
        } else {
            scaffoldTask = {
                nodeKey: getUniqueNodeKey(nextTasks, 'scaffold_vue3_project'),
                title: 'Scaffold the latest Vue 3 project',
                instruction: `Create the latest Vue project inside the Desktop directory ${requestedDirectoryPath}.`,
                dependencies: [directoryTask.nodeKey],
                assignedTool: 'executeCommand',
                toolInput: {
                    command: scaffoldCommand,
                    cwd: requestedDirectoryPath,
                    desktop: true,
                },
            };
            nextTasks.push(scaffoldTask);
        }
    
        let installTask = nextTasks.find((task) => task.nodeKey !== scaffoldTask.nodeKey && isVueInstallTask(task));
    
        if (installTask) {
            const installIndex = nextTasks.indexOf(installTask);
            installTask = {
                ...installTask,
                title: 'Install Vue 3 dependencies',
                instruction: `Install dependencies for the Vue project in the Desktop directory ${requestedDirectoryPath}.`,
                dependencies: [...new Set([...(installTask.dependencies || []), scaffoldTask.nodeKey])]
                    .filter((dependency) => dependency !== installTask.nodeKey),
                assignedTool: 'executeCommand',
                toolInput: {
                    command: 'npm install',
                    cwd: requestedDirectoryPath,
                    desktop: true,
                },
            };
            nextTasks[installIndex] = installTask;
        } else {
            installTask = {
                nodeKey: getUniqueNodeKey(nextTasks, 'install_vue3_dependencies'),
                title: 'Install Vue 3 dependencies',
                instruction: `Install dependencies for the Vue project in the Desktop directory ${requestedDirectoryPath}.`,
                dependencies: [scaffoldTask.nodeKey],
                assignedTool: 'executeCommand',
                toolInput: {
                    command: 'npm install',
                    cwd: requestedDirectoryPath,
                    desktop: true,
                },
            };
            nextTasks.push(installTask);
        }
    
        if (!isExplicitBuildRequest(goalPrompt)) {
            return nextTasks;
        }
    
        const buildScriptCommand = 'npm pkg set scripts.build="vite build"';
        let buildScriptTask = nextTasks.find((task) => /npm\s+pkg\s+set\s+scripts\.build=/i.test(String(task.toolInput?.command || '')));
    
        if (buildScriptTask) {
            const buildScriptIndex = nextTasks.indexOf(buildScriptTask);
            buildScriptTask = {
                ...buildScriptTask,
                title: 'Ensure the Vue build script exists',
                instruction: `Ensure ${requestedDirectoryPath}/package.json contains the build script "build": "vite build".`,
                dependencies: [...new Set([...(buildScriptTask.dependencies || []), installTask.nodeKey])]
                    .filter((dependency) => dependency !== buildScriptTask.nodeKey),
                assignedTool: 'executeCommand',
                toolInput: {
                    command: buildScriptCommand,
                    cwd: requestedDirectoryPath,
                    desktop: true,
                },
            };
            nextTasks[buildScriptIndex] = buildScriptTask;
        } else {
            buildScriptTask = {
                nodeKey: getUniqueNodeKey(nextTasks, 'ensure_vue_build_script'),
                title: 'Ensure the Vue build script exists',
                instruction: `Ensure ${requestedDirectoryPath}/package.json contains the build script "build": "vite build".`,
                dependencies: [installTask.nodeKey],
                assignedTool: 'executeCommand',
                toolInput: {
                    command: buildScriptCommand,
                    cwd: requestedDirectoryPath,
                    desktop: true,
                },
            };
            nextTasks.push(buildScriptTask);
        }
    
        let buildTask = nextTasks.find((task) => /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?build\b/i.test(String(task.toolInput?.command || '')));
    
        if (buildTask) {
            const buildIndex = nextTasks.indexOf(buildTask);
            buildTask = {
                ...buildTask,
                title: 'Verify the Vue production build',
                instruction: `Run the Vue production build in ${requestedDirectoryPath}.`,
                dependencies: [...new Set([...(buildTask.dependencies || []), buildScriptTask.nodeKey])]
                    .filter((dependency) => dependency !== buildTask.nodeKey),
                assignedTool: 'executeCommand',
                toolInput: {
                    command: 'npm run build',
                    cwd: requestedDirectoryPath,
                    desktop: true,
                },
            };
            nextTasks[buildIndex] = buildTask;
        } else {
            nextTasks.push({
                nodeKey: getUniqueNodeKey(nextTasks, 'verify_vue_build'),
                title: 'Verify the Vue production build',
                instruction: `Run the Vue production build in ${requestedDirectoryPath}.`,
                dependencies: [buildScriptTask.nodeKey],
                assignedTool: 'executeCommand',
                toolInput: {
                    command: 'npm run build',
                    cwd: requestedDirectoryPath,
                    desktop: true,
                },
            });
        }
    
        return nextTasks;
    };
    
    const inferExistingDesktopProjectPath = (tasks, goalPrompt) => {
        const directPath = cleanRelativeDirectoryPath(
            inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt),
        );
        if (directPath) {
            return directPath;
        }
    
        const existingDirectory = tasks.find(isDesktopDirectoryTask);
        const existingDirectoryPath = cleanRelativeDirectoryPath(existingDirectory?.toolInput?.path);
        if (existingDirectoryPath) {
            return existingDirectoryPath;
        }
    
        const cwdTask = tasks.find((task) => {
            const cwd = task.toolInput?.cwd || task.toolInput?.workingDirectory;
            return typeof cwd === 'string' && cwd.trim();
        });
        const cwdPath = cleanRelativeDirectoryPath(cwdTask?.toolInput?.cwd || cwdTask?.toolInput?.workingDirectory);
        if (cwdPath) {
            return cwdPath;
        }
    
        const projectMatch = String(goalPrompt || '').match(
            /\b(?:in|inside|under|within)\s+(?:the\s+)?(?:desktop\s+)?(?:folder\s+)?["']?([A-Za-z0-9_-]+)["']?(?=\s|$|[.,!?])/i,
        );
    
        return cleanRelativeDirectoryPath(projectMatch?.[1]);
    };
    
    const isPiniaProjectSetupRequest = (goalPrompt) => {
        if (!LOCAL_DESKTOP_OUTPUT_ENABLED) {
            return false;
        }
    
        const text = String(goalPrompt || '');
        const mentionsPinia = /\bpin(?:ia|ai)\b/i.test(text);
        const mentionsStore = /\b(?:store|state\s+management)\b/i.test(text);
        const requestsChange = /\b(?:add|install|setup|set\s+up|configure|enable|create|use|integrate|modify)\b/i.test(text);
        const mentionsProject = /\b(?:desktop|production|project|app|application|folder|directory)\b/i.test(text);
    
        return mentionsPinia && mentionsStore && requestsChange && mentionsProject;
    };
    
    const isPiniaInstallTask = (task) => {
        const toolInput = task.toolInput || {};
        const text = `${task.title || ''} ${task.instruction || ''} ${toolInput.command || ''}`;
    
        return /\b(?:npm|pnpm|yarn|bun)\s+install\s+pin(?:ia|ai)\b/i.test(text)
            || (/\bpin(?:ia|ai)\b/i.test(text) && /\b(?:install|dependency|package)\b/i.test(text));
    };
    
    const isPiniaStoreTask = (task) => {
        const toolInput = task.toolInput || {};
        const taskPath = String(toolInput.path || '').replace(/\\/g, '/');
        const text = `${task.title || ''} ${task.instruction || ''} ${taskPath}`;
    
        return /(?:^|\/)stores?\/[^\s/]+\.(?:js|ts)$/i.test(taskPath)
            || (/\b(?:pin(?:ia|ai)|state\s+management)\b/i.test(text)
                && /\b(?:store|counter)\b/i.test(text));
    };
    
    const isPiniaMainTask = (task) => {
        const toolInput = task.toolInput || {};
        const taskPath = String(toolInput.path || '').replace(/\\/g, '/');
        const text = `${task.title || ''} ${task.instruction || ''} ${taskPath}`;
    
        return /(?:^|\/)main\.(?:js|ts)$/i.test(taskPath)
            && /\b(?:pin(?:ia|ai)|register|configure|setup|set\s+up|enable|use)\b/i.test(text);
    };
    
    const ensurePiniaDesktopProjectTasks = (tasks, goalPrompt) => {
        if (!isPiniaProjectSetupRequest(goalPrompt)) {
            return tasks;
        }
    
        const projectPath = inferExistingDesktopProjectPath(tasks, goalPrompt);
        if (!projectPath) {
            return tasks;
        }
    
        const nextTasks = [...tasks];
        let directoryTask = nextTasks.find((task) => (
            isDesktopDirectoryTask(task)
            && cleanRelativeDirectoryPath(task.toolInput?.path) === projectPath
        ));
    
        if (!directoryTask) {
            directoryTask = {
                nodeKey: getUniqueNodeKey(nextTasks, 'ensure_desktop_project_directory'),
                title: `Ensure Desktop directory ${projectPath}`,
                instruction: `Ensure the existing Vue project directory ${projectPath} is available on the local Desktop.`,
                dependencies: [],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopDirectory',
                    path: projectPath,
                },
            };
            nextTasks.unshift(directoryTask);
        }
    
        const piniaInstallCommand = 'npm install pinia';
        let installTask = nextTasks.find(isPiniaInstallTask);
        if (installTask) {
            const installIndex = nextTasks.indexOf(installTask);
            installTask = {
                ...installTask,
                title: 'Install Pinia state management',
                instruction: `Install Pinia in the Vue project inside the Desktop directory ${projectPath}.`,
                dependencies: [...new Set([...(installTask.dependencies || []), directoryTask.nodeKey])]
                    .filter((dependency) => dependency !== installTask.nodeKey),
                assignedTool: 'executeCommand',
                toolInput: {
                    command: piniaInstallCommand,
                    cwd: projectPath,
                    desktop: true,
                },
            };
            nextTasks[installIndex] = installTask;
        } else {
            installTask = {
                nodeKey: getUniqueNodeKey(nextTasks, 'install_pinia'),
                title: 'Install Pinia state management',
                instruction: `Install Pinia in the Vue project inside the Desktop directory ${projectPath}.`,
                dependencies: [directoryTask.nodeKey],
                assignedTool: 'executeCommand',
                toolInput: {
                    command: piniaInstallCommand,
                    cwd: projectPath,
                    desktop: true,
                },
            };
            nextTasks.push(installTask);
        }
    
        const storePath = `${projectPath}/src/stores/counter.js`;
        let storeTask = nextTasks.find(isPiniaStoreTask);
        if (storeTask) {
            const storeIndex = nextTasks.indexOf(storeTask);
            storeTask = {
                ...storeTask,
                title: 'Update the requested Pinia store',
                instruction: `Create the Pinia store requested by the user at ${storePath}.`,
                dependencies: [...new Set([...(storeTask.dependencies || []), installTask.nodeKey])]
                    .filter((dependency) => dependency !== storeTask.nodeKey),
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopFile',
                    mode: 'update',
                    path: storePath,
                    content: typeof storeTask.toolInput?.content === 'string'
                        ? storeTask.toolInput.content
                        : '',
                },
            };
            nextTasks[storeIndex] = storeTask;
        } else {
            storeTask = {
                nodeKey: getUniqueNodeKey(nextTasks, 'create_pinia_store'),
                title: 'Create the requested Pinia store',
                instruction: `Create the Pinia store requested by the user at ${storePath}.`,
                dependencies: [installTask.nodeKey],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopFile',
                    mode: 'update',
                    path: storePath,
                    content: '',
                },
            };
            nextTasks.push(storeTask);
        }
    
        const mainPath = `${projectPath}/src/main.js`;
        let mainTask = nextTasks.find(isPiniaMainTask)
            || nextTasks.find((task) => /(?:^|\/)main\.(?:js|ts)$/i.test(String(task.toolInput?.path || '').replace(/\\/g, '/')));
        if (mainTask) {
            const mainIndex = nextTasks.indexOf(mainTask);
            mainTask = {
                ...mainTask,
                title: 'Register Pinia in main.js',
                instruction: `Register Pinia in ${mainPath} so the Vue application can use the store.`,
                dependencies: [...new Set([...(mainTask.dependencies || []), storeTask.nodeKey])]
                    .filter((dependency) => dependency !== mainTask.nodeKey),
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopFile',
                    mode: 'update',
                    path: mainPath,
                    content: typeof mainTask.toolInput?.content === 'string'
                        ? mainTask.toolInput.content
                        : '',
                },
            };
            nextTasks[mainIndex] = mainTask;
        } else {
            mainTask = {
                nodeKey: getUniqueNodeKey(nextTasks, 'register_pinia_main'),
                title: 'Register Pinia in main.js',
                instruction: `Register Pinia in ${mainPath} so the Vue application can use the store.`,
                dependencies: [storeTask.nodeKey],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopFile',
                    mode: 'update',
                    path: mainPath,
                    content: '',
                },
            };
            nextTasks.push(mainTask);
        }
    
        const existingBuildTask = nextTasks.find((task) => /\b(?:npm|pnpm|yarn|bun)\s+run\s+build\b/i.test(String(task.toolInput?.command || '')));
        if (existingBuildTask) {
            const buildIndex = nextTasks.indexOf(existingBuildTask);
            nextTasks[buildIndex] = {
                ...existingBuildTask,
                title: 'Verify Vue and Pinia build',
                instruction: `Build the Vue project in ${projectPath} to verify the Pinia setup.`,
                dependencies: [...new Set([...(existingBuildTask.dependencies || []), mainTask.nodeKey])]
                    .filter((dependency) => dependency !== existingBuildTask.nodeKey),
                assignedTool: 'executeCommand',
                toolInput: {
                    command: 'npm run build',
                    cwd: projectPath,
                    desktop: true,
                },
            };
        } else {
            nextTasks.push({
                nodeKey: getUniqueNodeKey(nextTasks, 'verify_vue_pinia_build'),
                title: 'Verify Vue and Pinia build',
                instruction: `Build the Vue project in ${projectPath} to verify the Pinia setup.`,
                dependencies: [mainTask.nodeKey],
                assignedTool: 'executeCommand',
                toolInput: {
                    command: 'npm run build',
                    cwd: projectPath,
                    desktop: true,
                },
            });
        }
    
        return nextTasks;
    };
    
    const cleanImageFileName = (value) => {
        if (typeof value !== 'string') {
            return null;
        }
    
        const fileName = value.trim().replace(/^['"`]|['"`]$/g, '');
        if (
            !fileName
            || fileName.startsWith('.')
            || fileName.includes('/')
            || fileName.includes('\\')
            || fileName.includes('..')
        ) {
            return null;
        }
    
        return /\.(?:png|jpe?g|webp)$/i.test(fileName) ? fileName : `${fileName}.png`;
    };
    
    const inferImageFileName = (task, toolInput) => {
        const directFileName = cleanImageFileName(toolInput.fileName);
        if (directFileName) {
            return directFileName;
        }
    
        const pathFileName = cleanImageFileName(toolInput.path);
        if (pathFileName) {
            return pathFileName;
        }
    
        const taskText = `${task.title || ''} ${task.instruction || ''}`;
        const quotedFileName = taskText.match(/\b(?:file|filename)\b[\s\S]{0,40}["']([^"']+)["']/i);
        return cleanImageFileName(quotedFileName?.[1]) || 'generated-image.png';
    };
    
    const isImageGenerationTask = (task) => {
        const toolInput = task.toolInput || {};
        const taskText = `${task.title || ''} ${task.instruction || ''} ${toolInput.prompt || ''}`;
        return IMAGE_INTENT_PATTERN.test(taskText)
            || (IMAGE_KEYWORD_PATTERN.test(taskText) && /\b(?:generate|create|draw|design|make|render)\b/i.test(taskText));
    };
    
    const wantsRemoteImageUrls = (goalPrompt) => IMAGE_URL_INTENT_PATTERN.test(String(goalPrompt || ''));
    
    const normalizeNonImageTask = (task) => {
        const toolInput = task.toolInput || {};
        const action = String(toolInput.action || '').trim().toLowerCase();
        const taskText = `${task.title || ''} ${task.instruction || ''}`;
    
        if (typeof toolInput.command === 'string' && toolInput.command.trim()) {
            return {
                ...task,
                assignedTool: 'executeCommand',
            };
        }
    
        if (['read', 'list', 'search', 'get', 'create', 'write', 'update', 'append', 'delete', 'remove', 'mkdir', 'createdirectory', 'create_directory'].includes(action)) {
            return {
                ...task,
                assignedTool: 'fileManager',
            };
        }
    
        if (/\b(?:list|show|inspect|scan|find)\b[\s\S]{0,80}\b(?:asset|file|folder|directory|workspace)\b/i.test(taskText)) {
            return {
                ...task,
                assignedTool: 'fileManager',
                toolInput: {
                    ...toolInput,
                    action: 'list',
                    path: cleanRelativeFilePath(toolInput.path) || '.',
                },
            };
        }
    
        if (/\b(?:file|html|json|css|javascript|homepage|webpage|metadata|project structure|directory|folder)\b/i.test(taskText)) {
            const isDirectoryTask = /\b(?:directory|folder|project structure)\b/i.test(taskText);
            const mentionedFile = taskText.match(/\b[A-Za-z0-9_-]+\.(?:html?|json|css|js|mjs|cjs|ts|tsx|jsx|md|txt)\b/i)?.[0];
            return {
                ...task,
                assignedTool: 'fileManager',
                toolInput: {
                    ...toolInput,
                    action: isDirectoryTask ? 'createDirectory' : 'create',
                    path: cleanRelativeFilePath(toolInput.path)
                        || cleanRelativeFilePath(toolInput.fileName)
                        || cleanRelativeFilePath(mentionedFile)
                        || (isDirectoryTask ? 'project' : 'output.txt'),
                },
            };
        }
    
        // Never allow a non-visual task to execute through the image provider.
        return {
            ...task,
            assignedTool: 'fileManager',
            toolInput: {
                ...toolInput,
                action: 'list',
                path: '.',
            },
        };
    };
    
    const normalizeImageTasks = (tasks, goalPrompt) => {
        const imageGoal = IMAGE_INTENT_PATTERN.test(String(goalPrompt || ''));
        const remoteImageUrls = wantsRemoteImageUrls(goalPrompt);
        const dynamicImageDependencyKeys = new Set();
        tasks.forEach((candidate) => {
            const serializedInput = containsDynamicImagePlaceholder(candidate.toolInput)
                ? JSON.stringify(candidate.toolInput)
                : '';
            for (const match of serializedInput.matchAll(/\{\{imageUrl:([A-Za-z0-9_-]+)\}\}/g)) {
                dynamicImageDependencyKeys.add(match[1]);
            }
        });
        const htmlSourceWithoutImages = isHtmlSourceRequest(goalPrompt)
            && !IMAGE_KEYWORD_PATTERN.test(String(goalPrompt || ''))
            && !IMAGE_URL_INTENT_PATTERN.test(String(goalPrompt || ''))
            && dynamicImageDependencyKeys.size === 0;
    
        if (htmlSourceWithoutImages) {
            const removedImageTaskKeys = new Set();
            const remainingTasks = tasks.filter((task) => {
                const isImageTask = task.assignedTool === IMAGE_GENERATOR_TOOL || isImageGenerationTask(task);
                if (isImageTask) {
                    removedImageTaskKeys.add(task.nodeKey);
                }
                return !isImageTask;
            });
    
            tasks = remainingTasks.map((task) => ({
                ...task,
                dependencies: (task.dependencies || [])
                    .filter((dependency) => !removedImageTaskKeys.has(dependency)),
            }));
        }
    
        return tasks.map((task) => {
            const imageTask = isImageGenerationTask(task);
    
            if (task.assignedTool === IMAGE_GENERATOR_TOOL && !imageTask) {
                return normalizeNonImageTask(task);
            }
    
            if (!imageGoal && !imageTask) {
                return task;
            }
    
            if (!imageTask) {
                return task;
            }
    
            const toolInput = task.toolInput || {};
            const prompt = typeof toolInput.prompt === 'string' && toolInput.prompt.trim()
                ? toolInput.prompt.trim()
                : String(task.instruction || task.title || goalPrompt).trim();
            const aspectRatio = ['1:1', '16:9', '9:16', '4:3', '3:4'].includes(toolInput.aspectRatio)
                ? toolInput.aspectRatio
                : '1:1';
    
            return {
                ...task,
                assignedTool: IMAGE_GENERATOR_TOOL,
                toolInput: {
                    ...toolInput,
                    prompt,
                    fileName: inferImageFileName(task, toolInput),
                    aspectRatio,
                    ...(remoteImageUrls || dynamicImageDependencyKeys.has(task.nodeKey)
                        ? {outputMode: 'url'}
                        : {}),
                },
            };
        });
    };
    
    const isVueBuildRequest = (goalPrompt) => {
        const text = String(goalPrompt || '');
        return LOCAL_DESKTOP_OUTPUT_ENABLED
            && /\b(?:vue(?:\.js)?|vue\s*3|vue3|vite)\b/i.test(text)
            && isExplicitBuildRequest(goalPrompt);
    };
    
    const isIndexHtmlTask = (task) => {
        const action = String(task.toolInput?.action || '').trim().toLowerCase();
        const directPath = String(task.toolInput?.path || '').replace(/\\/g, '/');
        const files = Array.isArray(task.toolInput?.files)
            ? task.toolInput.files
            : task.toolInput?.files && typeof task.toolInput.files === 'object'
                ? Object.entries(task.toolInput.files).map(([filePath]) => ({path: filePath}))
                : [];
    
        return (action === 'createdesktopfile' || action === 'create_desktop_file'
            || action === 'create' || action === 'createfile' || action === 'create_file'
            || action === 'update' || action === 'updatefile' || action === 'update_file'
            || action === 'createfiles' || action === 'create_files'
            || action === 'createdesktopfiles' || action === 'create_desktop_files')
            && (/\/(?:index\.html?)$/i.test(directPath) || /^(?:index\.html?)$/i.test(directPath)
                || files.some((file) => /(?:^|\/)index\.html?$/i.test(String(file?.path || '').replace(/\\/g, '/'))));
    };
    
    const ensureVueEntryPointTask = (tasks, goalPrompt) => {
        if (!isVueBuildRequest(goalPrompt)) {
            return tasks;
        }
    
        const requestedDirectoryPath = cleanRelativeDirectoryPath(
            inferDirectoryPath({title: '', instruction: ''}, {}, goalPrompt),
        );
    
        if (!requestedDirectoryPath || tasks.some(isIndexHtmlTask)) {
            return tasks;
        }
    
        const directoryTask = tasks.find((task) => (
            isDesktopDirectoryTask(task)
            && cleanRelativeDirectoryPath(task.toolInput?.path) === requestedDirectoryPath
        ));
        const entryTask = {
            nodeKey: getUniqueNodeKey(tasks, 'ensure_vue_entry_point'),
            title: 'Ensure the Vue index.html entry point',
            instruction: `Create the missing root index.html for the Vue project in Desktop/${requestedDirectoryPath} without replacing an existing file.`,
            dependencies: directoryTask ? [directoryTask.nodeKey] : [],
            assignedTool: 'fileManager',
            toolInput: {
                action: 'createDesktopFile',
                mode: 'create',
                ifExists: 'skip',
                path: `${requestedDirectoryPath}/index.html`,
                content: '<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <title>Vue Application</title>\n  </head>\n  <body>\n    <div id="app"></div>\n    <script type="module" src="/src/main.js"></script>\n  </body>\n</html>\n',
            },
        };
    
        const buildIndex = tasks.findIndex((task) => (
            task.assignedTool === 'executeCommand'
            && /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?build\b/i.test(String(task.toolInput?.command || ''))
        ));
    
        if (buildIndex < 0) {
            return [...tasks, entryTask];
        }
    
        const nextTasks = [...tasks];
        nextTasks.splice(buildIndex, 0, entryTask);
        const shiftedBuildTask = nextTasks[buildIndex + 1];
        nextTasks[buildIndex + 1] = {
            ...shiftedBuildTask,
            dependencies: [...new Set([...(shiftedBuildTask.dependencies || []), entryTask.nodeKey])],
        };
    
        return nextTasks;
    };
    
    const isVueBuildPlan = (tasks, goalPrompt) => {
        const goalText = String(goalPrompt || '');
        const planText = tasks.map((task) => {
            const toolInput = task.toolInput || {};
            const files = Array.isArray(toolInput.files)
                ? toolInput.files.map((file) => file?.path || '').join(' ')
                : '';
            return `${task.title || ''} ${task.instruction || ''} ${toolInput.command || ''} ${toolInput.path || ''} ${files}`;
        }).join(' ');
    
        const mentionsVue = /\b(?:vue(?:\.js)?|vue\s*3|vue3|vite)\b/i.test(`${goalText} ${planText}`);
        const hasVueSource = /(?:^|[\s/])[^\s/]+\.vue\b/i.test(planText);
        const hasBuildTask = /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?build\b|\bvite\s+build\b/i.test(planText);
    
        // A generated task must not upgrade a generic cleanup/preparation request
        // into a production build. Verification is allowed only when the user
        // explicitly requested it, while the source/build checks still protect
        // explicit Vue build requests whose wording omits the framework name.
        return LOCAL_DESKTOP_OUTPUT_ENABLED
            && mentionsVue
            && isExplicitBuildRequest(goalPrompt)
            && (isVueBuildRequest(goalPrompt) || (hasVueSource && hasBuildTask));
    };
    
    const isViteConfigTask = (task) => {
        const toolInput = task.toolInput || {};
        const directPath = String(toolInput.path || '').replace(/\\/g, '/');
        const files = Array.isArray(toolInput.files)
            ? toolInput.files.map((file) => file?.path || '').join(' ')
            : '';
        return /(?:^|\/)vite\.config\.(?:js|mjs|ts)$/i.test(`${directPath} ${files}`);
    };
    
    const ensureVueBuildToolingTasks = (tasks, goalPrompt) => {
        if (!isVueBuildPlan(tasks, goalPrompt)) {
            return tasks;
        }
    
        const requestedDirectoryPath = inferExistingDesktopProjectPath(tasks, goalPrompt);
        if (!requestedDirectoryPath) {
            return tasks;
        }
    
        const nextTasks = [...tasks];
        const directoryTask = nextTasks.find((task) => (
            isDesktopDirectoryTask(task)
            && cleanRelativeDirectoryPath(task.toolInput?.path) === requestedDirectoryPath
        ));
        const directoryDependency = directoryTask?.nodeKey ? [directoryTask.nodeKey] : [];
    
        let pluginInstallTask = nextTasks.find((task) => {
            const command = String(task.toolInput?.command || '');
            return /(?:npm|pnpm|yarn|bun)\s+install\b[\s\S]*@vitejs\/plugin-vue/i.test(command);
        });
    
        if (!pluginInstallTask) {
            pluginInstallTask = {
                nodeKey: getUniqueNodeKey(nextTasks, 'install_vue_vite_plugin'),
                title: 'Install the Vue Vite plugin',
                instruction: `Install @vitejs/plugin-vue in the Vue project inside Desktop/${requestedDirectoryPath}.`,
                dependencies: directoryDependency,
                assignedTool: 'executeCommand',
                toolInput: {
                    command: 'npm install --save-dev @vitejs/plugin-vue',
                    cwd: requestedDirectoryPath,
                    desktop: true,
                },
            };
            nextTasks.push(pluginInstallTask);
        } else {
            pluginInstallTask = {
                ...pluginInstallTask,
                dependencies: [...new Set([...(pluginInstallTask.dependencies || []), ...directoryDependency])],
                toolInput: {
                    ...pluginInstallTask.toolInput,
                    cwd: requestedDirectoryPath,
                    desktop: true,
                },
            };
            nextTasks[nextTasks.findIndex((task) => task.nodeKey === pluginInstallTask.nodeKey)] = pluginInstallTask;
        }
    
        let configTask = nextTasks.find(isViteConfigTask);
        if (!configTask) {
            configTask = {
                nodeKey: getUniqueNodeKey(nextTasks, 'ensure_vue_vite_config'),
                title: 'Create Vue Vite configuration',
                instruction: `Create vite.config.js in Desktop/${requestedDirectoryPath} with the Vue plugin enabled.`,
                dependencies: [...new Set([...directoryDependency, pluginInstallTask.nodeKey])],
                assignedTool: 'fileManager',
                toolInput: {
                    action: DESKTOP_FILE_ACTION,
                    mode: 'create',
                    ifExists: 'skip',
                    path: `${requestedDirectoryPath}/vite.config.js`,
                    content: "import { defineConfig } from 'vite';\nimport vue from '@vitejs/plugin-vue';\n\nexport default defineConfig({\n  plugins: [vue()],\n});\n",
                },
            };
            nextTasks.push(configTask);
        } else {
            configTask = {
                ...configTask,
                dependencies: [...new Set([...(configTask.dependencies || []), pluginInstallTask.nodeKey])],
            };
            nextTasks[nextTasks.findIndex((task) => task.nodeKey === configTask.nodeKey)] = configTask;
        }
    
        return nextTasks.map((task) => {
            const command = String(task.toolInput?.command || '');
            if (!/\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?build\b|\bvite\s+build\b/i.test(command)) {
                return task;
            }
    
            return {
                ...task,
                dependencies: [...new Set([...(task.dependencies || []), pluginInstallTask.nodeKey, configTask.nodeKey])],
            };
        });
    };
    
    const detectProjectGitState = (cwdOrProjectPath = '') => {
        const cleanRel = String(cwdOrProjectPath || '')
            .trim()
            .replace(/^[~\\/]*desktops?[\\/]+/i, '')
            .replace(/[\\/]+$/, '');
        let branch = 'main';
        let hasUpstream = false;
    
        if (!cleanRel) {
            return { branch, hasUpstream };
        }
    
        try {
            const gitDir = path.join(os.homedir(), 'Desktop', cleanRel, '.git');
            const headPath = path.join(gitDir, 'HEAD');
            if (fsSync.existsSync(headPath)) {
                const headContent = fsSync.readFileSync(headPath, 'utf8').trim();
                const refMatch = headContent.match(/^ref:\s*refs\/heads\/(.+)$/);
                if (refMatch && refMatch[1]) {
                    branch = refMatch[1].trim();
                }
            }
            const configPath = path.join(gitDir, 'config');
            if (fsSync.existsSync(configPath)) {
                const configContent = fsSync.readFileSync(configPath, 'utf8');
                const escapedBranch = branch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const branchSectionPattern = new RegExp(`\\[branch "${escapedBranch}"\\]([\\s\\S]*?)(?=\\n\\[|$)`, 'i');
                const sectionMatch = configContent.match(branchSectionPattern);
                if (sectionMatch && /\bremote\s*=/.test(sectionMatch[1]) && /\bmerge\s*=/.test(sectionMatch[1])) {
                    hasUpstream = true;
                }
            }
        } catch (_) {}
    
        return { branch, hasUpstream };
    };
    
    const formatStandardGitPushCommand = (branch = 'main', hasUpstream = false) => {
        return hasUpstream ? `git push origin ${branch}` : `git push -u origin ${branch}`;
    };
    
    const extractDynamicTargetBranch = (goalPrompt = '') => {
        const text = String(goalPrompt || '');
        const explicitBranchMatch = text.match(/\b(?:branch\s+to|set\s+(?:default\s+)?branch(?:\s+to)?|rename\s+branch\s+to|switch\s+to|checkout\s+(?:-b\s+)?|push\s+to\s+branch)\s+["'`]?([a-zA-Z0-9_./-]+)["'`]?/i);
        if (explicitBranchMatch && !['github', 'git', 'remote', 'origin', 'repo', 'repository', 'production', 'live', 'vercel', 'default'].includes(explicitBranchMatch[1].toLowerCase())) {
            return explicitBranchMatch[1];
        }
        return null;
    };
    
    const normalizeGitBranchTasks = (tasks, goalPrompt = '') => {
        if (!Array.isArray(tasks)) return tasks;
    
        const targetBranch = extractDynamicTargetBranch(goalPrompt);
        const commitIdx = tasks.findIndex((t) => {
            const cmd = String(t.toolInput?.command || '').toLowerCase();
            return cmd.includes('git commit');
        });
    
        const pushIdx = tasks.findIndex((t) => {
            const cmd = String(t.toolInput?.command || '').toLowerCase();
            return cmd.includes('git push');
        });
    
        if (pushIdx === -1) return tasks;
    
        const pushTask = tasks[pushIdx];
        const hasBranchTask = tasks.some((t) => {
            const cmd = String(t.toolInput?.command || '').toLowerCase();
            return cmd.includes('git branch -m') || cmd.includes('git checkout -b') || cmd.includes('git switch');
        });
    
        const gitState = detectProjectGitState(pushTask.toolInput?.cwd);
        const effectiveBranch = targetBranch || gitState.branch || 'main';
        const currentPushCmd = String(pushTask.toolInput?.command || '').trim();
        const isGenericHeadPush = /^git\s+push(?:\s+-u)?\s+origin\s+HEAD$/i.test(currentPushCmd);
    
        if ((!targetBranch && (isGenericHeadPush || /^git\s+push(?:\s+-u)?\s+origin\s+main$/i.test(currentPushCmd)))
            || (targetBranch && /^git\s+push/i.test(currentPushCmd))) {
            const useUpstream = targetBranch ? true : !gitState.hasUpstream;
            pushTask.toolInput.command = formatStandardGitPushCommand(effectiveBranch, !useUpstream);
            pushTask.title = `Push changes to origin/${effectiveBranch}`;
            pushTask.instruction = `Push committed changes to remote branch ${effectiveBranch}.`;
        }
    
        // Only inject a branch rename/switch task if the user explicitly requested changing to a specific branch
        if (targetBranch && !hasBranchTask) {
            const branchTask = {
                nodeKey: 'git_branch_target',
                title: `Set branch to ${targetBranch}`,
                instruction: `Ensure active branch is set to ${targetBranch} before pushing.`,
                dependencies: commitIdx !== -1 ? [tasks[commitIdx].nodeKey] : (pushTask.dependencies || []),
                assignedTool: 'executeCommand',
                toolInput: {
                    command: `git branch -M ${targetBranch}`,
                    cwd: pushTask.toolInput?.cwd,
                    desktop: pushTask.toolInput?.desktop,
                },
            };
    
            pushTask.dependencies = Array.from(new Set([...(pushTask.dependencies || []), 'git_branch_target']));
    
            const insertAt = commitIdx !== -1 ? commitIdx + 1 : pushIdx;
            const updated = [...tasks];
            updated.splice(insertAt, 0, branchTask);
            return updated;
        }
    
        return tasks;
    };
    
    const generateDynamicCommitMessage = (goalPrompt = '', tasks = []) => {
        const sanitizeMsg = (msg) => {
            return String(msg || '')
                .replace(/\[(?:Follow-up|Execution Context)[\s\S]*?\]/gi, '')
                .replace(/https?:\/\/[^\s]+/gi, '')
                .replace(/[\r\n\t]+/g, ' ')
                .replace(/["'`$\\;&|<>]/g, '')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 70);
        };
    
        const text = String(goalPrompt || '')
            .replace(/\[(?:Follow-up|Execution Context)[\s\S]*?\]/gi, '')
            .replace(/[\r\n\t]+/g, ' ')
            .trim();
    
        // 1. Explicit commit message in user prompt
        const quotedMatch = text.match(/(?:commit\s+(?:with\s+)?(?:message|msg|-m)?\s*["'“]([^"'”]+)["'”])/i);
        if (quotedMatch && quotedMatch[1]?.trim()) {
            return sanitizeMsg(quotedMatch[1].trim());
        }
    
        // 2. Identify only modified or created files from tasks (exclude read-only inspections)
        const changedFiles = [];
        if (Array.isArray(tasks)) {
            tasks.forEach((t) => {
                if (t.assignedTool === 'fileManager') {
                    const act = String(t.toolInput?.action || '').toLowerCase();
                    if (act.includes('read') || act.includes('list') || act.includes('search')) return;
                    const p = t.toolInput?.path || t.toolInput?.filePath;
                    if (p && typeof p === 'string') {
                        const base = p.split(/[\\/]/).pop();
                        if (base && !changedFiles.includes(base)) changedFiles.push(base);
                    }
                }
            });
        }
    
        const isVercelSetup = changedFiles.some((f) => /vercel\.json|index\.js/i.test(f)) && /vercel/i.test(text + changedFiles.join(' '));
        const fileScope = isVercelSetup
            ? '(vercel)'
            : (changedFiles.length === 1
                ? `(${changedFiles[0]})`
                : (changedFiles.length > 1 && changedFiles.length <= 3 ? `(${changedFiles.join(', ')})` : ''));
    
        // 3. Dynamic semantic intent inference
        if (isVercelSetup) {
            return sanitizeMsg(`fix(vercel): configure serverless API entry and routing`);
        }
        if (/\b(?:cannot\s+get|404|route|not\s+found)\b/i.test(text)) {
            return sanitizeMsg(`fix${fileScope}: add root route handler to resolve 404 Cannot GET /`);
        }
        if (/\b(?:fix|repair|bug|error|issue|problem|broken|crash)\b/i.test(text)) {
            const cleanGoal = text
                .replace(/^please\s+/i, '')
                .replace(/^i want (?:to )?/i, '')
                .replace(/https?:\/\/[^\s]+/gi, '')
                .replace(/\b(?:review\s+and|please|fix(?:\s+bug)?(?:\s+this)?(?:\s+url)?|to\s+correctly|correctly|again|still\s+error)\b/gi, '')
                .replace(/\s+/g, ' ')
                .trim();
            return sanitizeMsg(`fix${fileScope}: ${cleanGoal.length >= 6 ? cleanGoal : 'resolve server routing and runtime configuration'}`);
        }
        if (/\b(?:add|create|new|implement|feature)\b/i.test(text)) {
            const cleanGoal = text
                .replace(/^please\s+/i, '')
                .replace(/^i want (?:to )?/i, '')
                .replace(/\b(?:please)\b/gi, '')
                .replace(/\s+/g, ' ')
                .trim();
            return sanitizeMsg(`feat${fileScope}: ${cleanGoal.length >= 6 ? cleanGoal : 'implement requested application features'}`);
        }
        if (/\b(?:refactor|clean|structure|mvc|service)\b/i.test(text)) {
            return sanitizeMsg(`refactor${fileScope}: reorganize project architecture and modularize code`);
        }
        if (/\b(?:docs?|readme)\b/i.test(text)) {
            return sanitizeMsg(`docs${fileScope}: update documentation and project specifications`);
        }
        if (/\b(?:push|deploy|publish|release)\b/i.test(text)) {
            return sanitizeMsg(`chore${fileScope}: prepare changes and deploy to remote repository`);
        }
    
        const cleanText = text.replace(/^please\s+/i, '').replace(/^i want (?:to )?/i, '').trim();
        return sanitizeMsg(`chore${fileScope}: ${cleanText.length >= 6 ? cleanText : 'update project files and configurations'}`);
    };
    
    const normalizeGitCommitTasks = (tasks, goalPrompt) => {
        if (!Array.isArray(tasks) || !tasks.length) return tasks;
    
        const dynamicMsg = generateDynamicCommitMessage(goalPrompt, tasks);
    
        return tasks.map((t) => {
            if (t.assignedTool === 'executeCommand') {
                const cmd = String(t.toolInput?.command || '').trim();
                const isCommitCmd = /^git\s+commit\b/i.test(cmd);
                if (!isCommitCmd) return t;
    
                const isGenericCmd = /^git\s+commit\s+-m\s*["'](?:initial\s+commit|update|commit|save|changes|prepare\s+changes|fix:\s*(?:fix\s*)?(?:this\s*)?(?:bug|url|to\s*correctly).*?)["']$/i.test(cmd);
                const isGenericTitle = /^(?:Commit server changes|Commit changes|Git commit)$/i.test(String(t.title || '').trim());
    
                if (isGenericCmd || isGenericTitle) {
                    const finalMsg = isGenericCmd ? dynamicMsg : (cmd.match(/-m\s*["']([^"']+)["']/)?.[1] || dynamicMsg);
                    return {
                        ...t,
                        title: `Commit: ${finalMsg}`,
                        instruction: `Commit staged changes with message: "${finalMsg}"`,
                        toolInput: {
                            ...t.toolInput,
                            command: `git commit -m "${finalMsg}"`,
                        },
                    };
                }
            }
            return t;
        });
    };
    
    const normalizeServerReviewAndFixTasks = (tasks, goalPrompt, localDestination) => {
        const text = String(goalPrompt || '').trim();
        if (!text) return tasks;
    
        const urlMatch = text.match(/https?:\/\/[^\s]+/i);
        if (!urlMatch) return tasks;
    
        const targetUrl = urlMatch[0].replace(/[.,;!?]+$/, '');
        const isLocalTarget = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(targetUrl);
        const isFixOrReviewRequest = /\b(?:review|modify|fix|update|repair|troubleshoot|debug|solve|check|cannot\s+get|404|error)\b/i.test(text);
        if (!isFixOrReviewRequest) return tasks;
    
        let projectPath = null;
        const rawUrlDomain = (targetUrl.match(/https?:\/\/([a-z0-9_-]+)/i)?.[1] || '').toLowerCase();
        const urlDomain = rawUrlDomain.replace(/-[a-z0-9]{4}$/i, '').replace(/[^a-z0-9]/g, '');
        const cleanSuffix = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/(?:self|app|api|backend|frontend|web|live|prod|production|stage|staging|client|server)$/g, '');
        const cleanUrl = cleanSuffix(urlDomain);
    
        const dest = normalizeLocalDestination(localDestination);
        const destNorm = String(dest?.relativePath || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const cleanDest = cleanSuffix(destNorm);
    
        const isDesktopProject = (relativePath) => {
            if (!relativePath) return false;
            const absolutePath = path.join(os.homedir(), 'Desktop', relativePath);
            try {
                return fsSync.existsSync(absolutePath)
                    && (fsSync.existsSync(path.join(absolutePath, 'package.json'))
                        || fsSync.existsSync(path.join(absolutePath, '.git')));
            } catch (_) {
                return false;
            }
        };
    
        // The active project selected in the UI is authoritative. Deployment URLs
        // commonly contain random Vercel suffixes, so requiring a literal hostname
        // match can silently bind the repair to no project at all.
        if (dest?.relativePath && (isDesktopProject(dest.relativePath) || Boolean(localDestination))
            && (cleanUrl === cleanDest
                || (cleanUrl.length >= 4 && cleanDest.includes(cleanUrl))
                || (cleanDest.length >= 4 && cleanUrl.includes(cleanDest))
                || Boolean(localDestination))) {
            projectPath = dest.relativePath;
        } else {
            for (const t of tasks) {
                const candidates = [t.toolInput?.cwd, t.toolInput?.path, t.toolInput?.filePath]
                    .filter((candidate) => typeof candidate === 'string');
                for (const candidate of candidates) {
                    const normalizedCandidate = candidate
                        .replace(/^.*?[\\/]Desktop[\\/]+/i, '')
                        .replace(/^desktop[\\/]+/i, '')
                        .replace(/[\\/]+$/, '');
                    const segments = normalizedCandidate.split(/[\\/]/).filter(Boolean);
                    for (let index = 1; index <= segments.length; index += 1) {
                        const candidateProject = segments.slice(0, index).join('/');
                        if (isDesktopProject(candidateProject)) {
                            projectPath = candidateProject;
                            break;
                        }
                    }
                    if (projectPath) break;
                }
                if (projectPath) break;
            }
            if (!projectPath && /sample-res-tful-api/i.test(targetUrl)) {
                projectPath = 'Api-Productions/Sample-RESTful-API-';
            }
        }
    
        if (!projectPath) return tasks;
    
        const desktopProjectPath = `Desktop/${projectPath.replace(/^desktop[\\/]+/i, '')}`;
        const cleanRelativePath = projectPath.replace(/^desktop[\\/]+/i, '').replace(/[\\/]+$/, '');
        const desktopAbsRoot = path.join(os.homedir(), 'Desktop', cleanRelativePath);
        const expressEntryCandidates = ['src/app.js', 'app.js', 'src/index.js', 'index.js', 'src/server.js', 'server.js'];
        const detectedExpressEntry = expressEntryCandidates.find((candidate) => {
            try {
                return fsSync.existsSync(path.join(desktopAbsRoot, candidate));
            } catch (_) {
                return false;
            }
        }) || 'app.js';
    
        const fixVercelApiEntryTask = (task) => {
            const p = String(task?.toolInput?.path || '').replace(/\\/g, '/');
            if (task?.assignedTool === 'fileManager' && /(?:^|\/)api\/index\.js$/i.test(p) && typeof task?.toolInput?.content === 'string') {
                const fixedContent = task.toolInput.content.replace(/require\(\s*['"]\.\.\/app(?:\.js)?['"]\s*\)/g, `require('../${detectedExpressEntry}')`);
                return {
                    ...task,
                    toolInput: {
                        ...task.toolInput,
                        path: `${cleanRelativePath}/api/index.js`,
                        content: fixedContent,
                    },
                };
            }
            return task;
        };
    
        const isGitPushTask = (task) => {
            const cmd = String(task?.toolInput?.command || '').toLowerCase();
            return task?.assignedTool === 'executeCommand'
                && (cmd.includes('git push') || cmd.includes('push origin'));
        };
    
        const removeLocalPushTasks = (taskList) => {
            if (!isLocalTarget) return taskList;
    
            const pushNodeKeys = new Set(taskList.filter(isGitPushTask).map((task) => task.nodeKey));
            if (pushNodeKeys.size === 0) return taskList;
    
            const retainedTasks = taskList.filter((task) => !pushNodeKeys.has(task.nodeKey));
            const retainedNodeKeys = new Set(retainedTasks.map((task) => task.nodeKey));
    
            return retainedTasks.map((task, index) => {
                if (!Array.isArray(task.dependencies)) return task;
    
                const dependencies = task.dependencies.filter((dependency) => (
                    retainedNodeKeys.has(dependency) && !pushNodeKeys.has(dependency)
                ));
                if (dependencies.length > 0 || task.dependencies.length === 0) {
                    return {...task, dependencies};
                }
    
                const previousTask = retainedTasks[index - 1];
                return {
                    ...task,
                    dependencies: previousTask?.nodeKey ? [previousTask.nodeKey] : [],
                };
            });
        };
    
        // Localhost fixes should remain local. A localhost URL cannot be deployed by
        // pushing to GitHub, so remove any model-generated push task before rebuilding
        // the verification chain.
        const normalizedExistingTasks = removeLocalPushTasks(tasks.map(fixVercelApiEntryTask));
    
        const hasHttpTask = normalizedExistingTasks.some((t) => t.assignedTool === 'httpRequester');
        const hasServerCodeUpdateTask = normalizedExistingTasks.some((t) => {
            const action = String(t.toolInput?.action || '').toLowerCase();
            const requestedPath = String(t.toolInput?.path || '').replace(/\\/g, '/');
            const isProjectMetadata = /(?:^|\/)(?:package(?:-lock)?\.json)$/i.test(requestedPath);
            return t.assignedTool === 'fileManager'
                && (['create', 'update', 'createdesktopfile', 'write', 'ensureRootRoute', 'ensurerootroute'].includes(action)
                    || /(?:^|\/)(?:api\/index\.js|vercel\.json)$/i.test(requestedPath))
                && !action.includes('directory')
                && !isProjectMetadata;
        });
        const hasPushTask = normalizedExistingTasks.some(isGitPushTask);
        const hasLiveVerificationTask = normalizedExistingTasks.some((t) => (
            t.assignedTool === 'httpRequester'
            && (String(t.nodeKey || '').toLowerCase().includes('verify')
                || String(t.title || '').toLowerCase().includes('verify'))
            && t.toolInput?.expectedStatus
        ));
    
        if (hasHttpTask && hasServerCodeUpdateTask && hasPushTask && hasLiveVerificationTask) {
            return normalizedExistingTasks;
        }
    
        if (hasServerCodeUpdateTask && !hasPushTask) {
            const updatedTasks = [...normalizedExistingTasks];
            const lastTask = normalizedExistingTasks[normalizedExistingTasks.length - 1];
            const targetBranch = extractDynamicTargetBranch(goalPrompt);
    
            const hasCommitTask = tasks.some((t) => {
                const cmd = String(t.toolInput?.command || '').toLowerCase();
                return t.assignedTool === 'executeCommand' && cmd.includes('git commit');
            });
    
            if (!hasCommitTask) {
                updatedTasks.push({
                    nodeKey: 'git_stage_changes',
                    title: `Stage changes in ${cleanRelativePath}`,
                    instruction: 'Run git add . to stage modified and newly created files.',
                    dependencies: [lastTask.nodeKey],
                    assignedTool: 'executeCommand',
                    toolInput: {
                        command: 'git add .',
                        cwd: desktopProjectPath,
                        desktop: true,
                    },
                });
    
                const dynamicCommitMsg = generateDynamicCommitMessage(goalPrompt, tasks);
                updatedTasks.push({
                    nodeKey: 'git_commit_changes',
                    title: `Commit: ${dynamicCommitMsg}`,
                    instruction: `Commit staged changes with message: "${dynamicCommitMsg}".`,
                    dependencies: ['git_stage_changes'],
                    assignedTool: 'executeCommand',
                    toolInput: {
                        command: `git commit -m "${dynamicCommitMsg}"`,
                        cwd: desktopProjectPath,
                        desktop: true,
                    },
                });
            }
    
            const commitDep = hasCommitTask
                ? tasks.find((t) => String(t.toolInput?.command || '').toLowerCase().includes('git commit')).nodeKey
                : 'git_commit_changes';
    
            if (isLocalTarget) {
                if (!hasLiveVerificationTask) {
                    updatedTasks.push({
                        nodeKey: 'verify_local_endpoint',
                        title: 'Verify local API endpoint',
                        instruction: `Verify ${targetUrl} returns HTTP 200 after the local repair.`,
                        dependencies: [commitDep],
                        assignedTool: 'httpRequester',
                        toolInput: {
                            method: 'GET',
                            url: targetUrl,
                            expectedStatus: 200,
                            failOnStatus: true,
                            retryAttempts: 3,
                            retryDelayMs: 1000,
                        },
                    });
                }
                return updatedTasks;
            }
    
            const hasBranchTask = tasks.some((t) => {
                const cmd = String(t.toolInput?.command || '').toLowerCase();
                return t.assignedTool === 'executeCommand' && (cmd.includes('git branch -m') || cmd.includes('checkout -b') || cmd.includes('git switch'));
            });
    
            let pushDep = commitDep;
            if (targetBranch && !hasBranchTask) {
                updatedTasks.push({
                    nodeKey: 'git_branch_target',
                    title: `Set branch to ${targetBranch}`,
                    instruction: `Ensure active branch is set to ${targetBranch} before pushing.`,
                    dependencies: [commitDep],
                    assignedTool: 'executeCommand',
                    toolInput: {
                        command: `git branch -M ${targetBranch}`,
                        cwd: desktopProjectPath,
                        desktop: true,
                    },
                });
                pushDep = 'git_branch_target';
            }
    
            const gitState = detectProjectGitState(cleanRelativePath);
            const pushBranchRef = targetBranch || gitState.branch || 'main';
            const standardPushCmd = formatStandardGitPushCommand(pushBranchRef, targetBranch ? false : gitState.hasUpstream);
            updatedTasks.push({
                nodeKey: 'git_push_deploy',
                title: `Push changes to origin/${pushBranchRef}`,
                instruction: `Push committed changes to remote branch ${pushBranchRef}.`,
                dependencies: [pushDep],
                assignedTool: 'executeCommand',
                toolInput: {
                    command: standardPushCmd,
                    cwd: desktopProjectPath,
                    desktop: true,
                },
            });
    
            updatedTasks.push({
                nodeKey: 'verify_live_endpoint',
                title: 'Verify live API endpoint',
                instruction: `Verify ${targetUrl} returns HTTP 200 after the deployment is pushed.`,
                dependencies: ['git_push_deploy'],
                assignedTool: 'httpRequester',
                toolInput: {
                    method: 'GET',
                    url: targetUrl,
                    expectedStatus: 200,
                    failOnStatus: true,
                    retryAttempts: 5,
                    retryDelayMs: 4000,
                },
            });
    
            return updatedTasks;
        }
    
        const newTasks = [];
        const targetBranch = extractDynamicTargetBranch(goalPrompt);
    
        newTasks.push({
            nodeKey: 'test_live_endpoint',
            title: 'Test live API endpoint',
            instruction: `Send GET request to ${targetUrl} to diagnose current server response and status.`,
            dependencies: [],
            assignedTool: 'httpRequester',
            toolInput: {
                method: 'GET',
                url: targetUrl,
                allowFailure: true,
            },
        });
    
        newTasks.push({
            nodeKey: 'inspect_server_entry',
            title: 'Inspect server entry file',
            instruction: `Read ${detectedExpressEntry} in ${cleanRelativePath} to inspect existing routes and configuration.`,
            dependencies: ['test_live_endpoint'],
            assignedTool: 'fileManager',
            toolInput: {
                action: 'readDesktopFile',
                path: `${cleanRelativePath}/${detectedExpressEntry}`,
                desktop: true,
            },
        });
    
        let prevDep = 'inspect_server_entry';
    
        newTasks.push({
            nodeKey: 'ensure_root_route',
            title: 'Ensure root API route',
            instruction: `Ensure ${detectedExpressEntry} responds to GET / with a JSON API status response.`,
            dependencies: [prevDep],
            assignedTool: 'fileManager',
            toolInput: {
                action: 'ensureRootRoute',
                path: `${cleanRelativePath}/${detectedExpressEntry}`,
                desktop: true,
            },
        });
        prevDep = 'ensure_root_route';
    
        // If deploying to Vercel, configure api/index.js and vercel.json serverless routing
        if (/vercel\.app/i.test(targetUrl)) {
            newTasks.push({
                nodeKey: 'create_vercel_api_entry',
                title: 'Create Vercel serverless API entry',
                instruction: `Create api/index.js in ${cleanRelativePath} to wrap Express app (${detectedExpressEntry}) as a Vercel serverless function.`,
                dependencies: [prevDep],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopFile',
                    mode: 'update',
                    path: `${cleanRelativePath}/api/index.js`,
                    content: `const app = require('../${detectedExpressEntry}');\n\nmodule.exports = app;\n`,
                    desktop: true,
                    overwrite: true,
                },
            });
            prevDep = 'create_vercel_api_entry';
    
            newTasks.push({
                nodeKey: 'configure_vercel_routing',
                title: 'Configure Vercel serverless routing',
                instruction: `Create vercel.json in ${cleanRelativePath} to route all incoming requests to the api/index.js serverless function.`,
                dependencies: [prevDep],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopFile',
                    mode: 'update',
                    path: `${cleanRelativePath}/vercel.json`,
                    content: '{\n  "version": 2,\n  "rewrites": [\n    {\n      "source": "/(.*)",\n      "destination": "/api/index.js"\n    }\n  ]\n}\n',
                    desktop: true,
                    overwrite: true,
                },
            });
            prevDep = 'configure_vercel_routing';
    
            try {
                if (fsSync.existsSync(path.join(desktopAbsRoot, 'src', 'api', 'index.js'))) {
                    newTasks.push({
                        nodeKey: 'cleanup_misplaced_src_api',
                        title: 'Remove misplaced src/api directory',
                        instruction: `Remove misplaced src/api directory in ${cleanRelativePath} now that root api/index.js is configured.`,
                        dependencies: [prevDep],
                        assignedTool: 'fileManager',
                        toolInput: {
                            action: 'deleteDesktopPath',
                            path: `${cleanRelativePath}/src/api`,
                            kind: 'directory',
                            ignoreMissing: true,
                        },
                    });
                    prevDep = 'cleanup_misplaced_src_api';
                }
            } catch (_) {}
        }
    
        // Verify syntax with a SINGLE safe command (no chaining with &&)
        newTasks.push({
            nodeKey: 'verify_server_syntax',
            title: 'Verify server syntax',
            instruction: `Verify JavaScript syntax of ${detectedExpressEntry} using node -c.`,
            dependencies: [prevDep],
            assignedTool: 'executeCommand',
            toolInput: {
                command: `node -c ${detectedExpressEntry}`,
                cwd: desktopProjectPath,
                desktop: true,
            },
        });
    
        newTasks.push({
            nodeKey: 'git_stage_changes',
            title: `Stage changes in ${cleanRelativePath}`,
            instruction: 'Run git add . to stage server fixes.',
            dependencies: ['verify_server_syntax'],
            assignedTool: 'executeCommand',
            toolInput: {
                command: 'git add .',
                cwd: desktopProjectPath,
                desktop: true,
            },
        });
    
        const dynamicCommitMsg = generateDynamicCommitMessage(goalPrompt, newTasks);
        newTasks.push({
            nodeKey: 'git_commit_changes',
            title: `Commit: ${dynamicCommitMsg}`,
            instruction: `Commit server implementation with message: "${dynamicCommitMsg}".`,
            dependencies: ['git_stage_changes'],
            assignedTool: 'executeCommand',
            toolInput: {
                command: `git commit -m "${dynamicCommitMsg}"`,
                cwd: desktopProjectPath,
                desktop: true,
            },
        });
    
        if (isLocalTarget) {
            newTasks.push({
                nodeKey: 'verify_local_endpoint',
                title: 'Verify local API endpoint',
                instruction: `Verify ${targetUrl} returns HTTP 200 after the local repair.`,
                dependencies: ['git_commit_changes'],
                assignedTool: 'httpRequester',
                toolInput: {
                    method: 'GET',
                    url: targetUrl,
                    expectedStatus: 200,
                    failOnStatus: true,
                    retryAttempts: 3,
                    retryDelayMs: 1000,
                },
            });
            return newTasks;
        }
    
        let pushDep = 'git_commit_changes';
        if (targetBranch) {
            newTasks.push({
                nodeKey: 'git_branch_target',
                title: `Set branch to ${targetBranch}`,
                instruction: `Ensure active branch is set to ${targetBranch} before pushing.`,
                dependencies: ['git_commit_changes'],
                assignedTool: 'executeCommand',
                toolInput: {
                    command: `git branch -M ${targetBranch}`,
                    cwd: desktopProjectPath,
                    desktop: true,
                },
            });
            pushDep = 'git_branch_target';
        }
    
        const gitState = detectProjectGitState(cleanRelativePath);
        const pushBranchRef = targetBranch || gitState.branch || 'main';
        const standardPushCmd = formatStandardGitPushCommand(pushBranchRef, targetBranch ? false : gitState.hasUpstream);
        newTasks.push({
            nodeKey: 'git_push_deploy',
            title: `Push changes to origin/${pushBranchRef}`,
            instruction: `Push commit to remote repository (${pushBranchRef}) to trigger live deployment.`,
            dependencies: [pushDep],
            assignedTool: 'executeCommand',
            toolInput: {
                command: standardPushCmd,
                cwd: desktopProjectPath,
                desktop: true,
            },
        });
    
        newTasks.push({
            nodeKey: 'verify_live_endpoint',
            title: 'Verify live API endpoint',
            instruction: `Verify ${targetUrl} returns HTTP 200 after the deployment is pushed.`,
            dependencies: ['git_push_deploy'],
            assignedTool: 'httpRequester',
            toolInput: {
                method: 'GET',
                url: targetUrl,
                expectedStatus: 200,
                failOnStatus: true,
                retryAttempts: 5,
                retryDelayMs: 4000,
            },
        });
    
        return newTasks;
    };
    
    const normalizeGitPushWorkflowTasks = (tasks, goalPrompt, localDestination) => {
        const text = String(goalPrompt || '').trim();
        if (!text) return tasks;
    
        const isGitPushIntent = /\b(?:push|deploy|publish)\b.*\b(?:github|git|remote|origin|repo)\b/i.test(text)
            || /\b(?:git\s+push|push\s+to\s+github|deploy\s+to\s+github|push\s+code)\b/i.test(text)
            || /^[\s\w]*push[\s\w]*github[\s\w]*$/i.test(text);
    
        if (!isGitPushIntent) return tasks;
    
        let projectPath = null;
        const dest = normalizeLocalDestination(localDestination);
        if (dest?.relativePath) {
            projectPath = dest.relativePath;
        } else {
            for (const t of tasks) {
                const candidate = t.toolInput?.cwd || t.toolInput?.path;
                if (typeof candidate === 'string' && candidate.toLowerCase().includes('sample-res-tful-api')) {
                    projectPath = candidate.replace(/^desktop[\\/]+/i, '').replace(/[\\/]+$/, '');
                    break;
                }
            }
            if (!projectPath) {
                projectPath = 'Api-Productions/Sample-RESTful-API-';
            }
        }
    
        const desktopProjectPath = `Desktop/${projectPath.replace(/^desktop[\\/]+/i, '')}`;
        const dynamicCommitMsg = generateDynamicCommitMessage(goalPrompt, tasks);
        const targetBranch = extractDynamicTargetBranch(goalPrompt);
        const gitState = detectProjectGitState(projectPath);
        const pushBranchRef = targetBranch || gitState.branch || 'main';
        const standardPushCmd = formatStandardGitPushCommand(pushBranchRef, targetBranch ? false : gitState.hasUpstream);
    
        // Preserve the requested repair/test work. Previously this normalizer
        // returned only the Git tasks, so a combined "fix and push" request could
        // silently discard the actual file fixes before publishing.
        const gitLifecyclePattern = /^git\s+(?:status|add|commit|push)\b|^git\s+(?:branch\s+-M|checkout|switch)\b/i;
        const removedGitTaskKeys = new Set(
            (Array.isArray(tasks) ? tasks : [])
                .filter((task) => gitLifecyclePattern.test(String(task.toolInput?.command || '').trim()))
                .map((task) => task.nodeKey),
        );
        const preservedTasks = (Array.isArray(tasks) ? tasks : [])
            .filter((task) => !removedGitTaskKeys.has(task.nodeKey))
            .map((task) => ({
                ...task,
                dependencies: (task.dependencies || []).filter((dependency) => !removedGitTaskKeys.has(dependency)),
            }));
        const preservedTaskKeys = preservedTasks.map((task) => task.nodeKey).filter(Boolean);
    
        const workflowTasks = [
            ...preservedTasks,
            {
                nodeKey: 'git_status_check',
                title: `Check git status in ${projectPath}`,
                instruction: 'Check git status in the project directory to inspect modified and untracked files.',
                dependencies: preservedTaskKeys,
                assignedTool: 'executeCommand',
                toolInput: {
                    command: 'git status',
                    cwd: desktopProjectPath,
                    desktop: true,
                },
            },
            {
                nodeKey: 'git_stage_changes',
                title: `Stage changes in ${projectPath}`,
                instruction: 'Run git add . to stage all project files for commit.',
                dependencies: ['git_status_check'],
                assignedTool: 'executeCommand',
                toolInput: {
                    command: 'git add .',
                    cwd: desktopProjectPath,
                    desktop: true,
                },
            },
            {
                nodeKey: 'git_commit_changes',
                title: `Commit: ${dynamicCommitMsg}`,
                instruction: `Commit staged changes with message: "${dynamicCommitMsg}".`,
                dependencies: ['git_stage_changes'],
                assignedTool: 'executeCommand',
                toolInput: {
                    command: `git commit -m "${dynamicCommitMsg}"`,
                    cwd: desktopProjectPath,
                    desktop: true,
                },
            },
        ];
    
        let pushDep = 'git_commit_changes';
        if (targetBranch) {
            workflowTasks.push({
                nodeKey: 'git_branch_target',
                title: `Set branch to ${targetBranch}`,
                instruction: `Ensure active branch is set to ${targetBranch} before pushing.`,
                dependencies: ['git_commit_changes'],
                assignedTool: 'executeCommand',
                toolInput: {
                    command: `git branch -M ${targetBranch}`,
                    cwd: desktopProjectPath,
                    desktop: true,
                },
            });
            pushDep = 'git_branch_target';
        }
    
        workflowTasks.push({
            nodeKey: 'git_push_deploy',
            title: `Push changes to origin/${pushBranchRef}`,
            instruction: `Push commit to remote repository (${pushBranchRef}).`,
            dependencies: [pushDep],
            assignedTool: 'executeCommand',
            toolInput: {
                command: standardPushCmd,
                cwd: desktopProjectPath,
                desktop: true,
            },
        });
    
        return workflowTasks;
    };

    return {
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
    };
};

module.exports = {createPlannerRules};
