const test = require('node:test');
const assert = require('node:assert/strict');

process.env.LOCAL_DESKTOP_OUTPUT = 'true';

const {
    completeExplicitProjectTreePlan,
    isNodeProjectSetupRequest,
    isPhpProjectSetupRequest,
    normalizePlan,
    validatePlan,
} = require('../core/planner');
const dbPool = require('../configs/db');

test.after(async () => {
    await dbPool.end();
});

test('locks PHP project prompts to PHP and rejects Node/Express artifacts', () => {
    const goalPrompt = `Build a complete PHP 8+ MySQL e-commerce website using PDO, Bootstrap 5, and XAMPP directly on the Desktop in Project-PHP.`;

    assert.equal(isPhpProjectSetupRequest(goalPrompt), true);
    assert.equal(isNodeProjectSetupRequest(goalPrompt), false);

    const invalidPlan = {
        workflowTitle: 'Project-PHP',
        summary: 'Create the PHP e-commerce website.',
        tasks: [{
            nodeKey: 'create_node_route',
            title: 'Create Express item routes',
            instruction: 'Create the route file.',
            dependencies: [],
            assignedTool: 'fileManager',
            toolInput: {
                action: 'createDesktopFile',
                path: 'Project-PHP/routes/itemRoutes.js',
                content: `const express = require('express');\nmodule.exports = express.Router();`,
            },
        }],
    };

    const validation = validatePlan(invalidPlan, {goalPrompt});
    assert.equal(validation.success, false);
    assert.match(validation.error.message, /Technology stack mismatch/i);
});

test('clamps an overlong workflow title before schema validation', () => {
    const plan = {
        workflowTitle: 'Production E-Commerce REST API '.repeat(12),
        summary: 'Create the requested API.',
        tasks: [{
            nodeKey: 'task_1',
            title: 'Create project',
            instruction: 'Create the project files.',
            dependencies: [],
            assignedTool: 'fileManager',
            toolInput: {},
        }],
    };

    const normalized = normalizePlan(plan);
    const validation = validatePlan(plan);

    assert.equal(normalized.workflowTitle.length, 255);
    assert.equal(validation.success, true);
});

test('treats an explicit project tree as required and does not delete src for clean architecture wording', () => {
    const goalPrompt = `Goal: Create a production-grade E-Commerce REST API from scratch using Node.js and MySQL.
Target Destination: Create directly on my Mac Desktop in a folder named "E-Commerce-API" (Path: ~/Desktop/E-Commerce-API).
Initialize a clean package.json with the requested dependencies.
Folder Structure & Clean Layered Architecture:
├── database/
│   ├── schema.sql
│   └── seed.sql
├── src/
│   ├── configs/
│   │   ├── db.js
│   │   └── env.js
│   ├── controllers/
│   │   ├── authController.js
│   │   └── productController.js
│   ├── services/
│   │   ├── authService.js
│   │   └── orderService.js
│   ├── routes/
│   │   ├── index.js
│   │   └── authRoutes.js
│   ├── middlewares/
│   │   ├── authMiddleware.js
│   │   └── errorHandler.js
│   ├── validators/
│   │   ├── authValidator.js
│   │   └── orderValidator.js
│   ├── utils/
│   │   ├── apiError.js
│   │   └── response.js
│   ├── app.js
│   └── server.js
├── .env.example
├── .gitignore
└── README.md
Also create package.json.`;

    const requestedFiles = [
        'database/schema.sql',
        'database/seed.sql',
        'src/configs/db.js',
        'src/configs/env.js',
        'src/controllers/authController.js',
        'src/controllers/productController.js',
        'src/services/authService.js',
        'src/services/orderService.js',
        'src/routes/index.js',
        'src/routes/authRoutes.js',
        'src/middlewares/authMiddleware.js',
        'src/middlewares/errorHandler.js',
        'src/validators/authValidator.js',
        'src/validators/orderValidator.js',
        'src/utils/apiError.js',
        'src/utils/response.js',
        'src/app.js',
        'src/server.js',
        '.env.example',
        '.gitignore',
        'README.md',
        'package.json',
    ];
    const createFileTask = (relativePath, index) => ({
        nodeKey: `file_${index + 1}`,
        title: `Create ${relativePath}`,
        instruction: `Create ${relativePath} with complete implementation.`,
        dependencies: [],
        assignedTool: 'fileManager',
        toolInput: {
            action: 'createDesktopFile',
            path: `E-Commerce-API/${relativePath}`,
            content: relativePath.endsWith('.json') ? '{}' : '// generated',
        },
    });

    const completePlan = {
        workflowTitle: 'E-Commerce API',
        summary: 'Create the requested API.',
        tasks: [
            {
                nodeKey: 'create_project',
                title: 'Create project directory',
                instruction: 'Create E-Commerce-API.',
                dependencies: [],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopDirectory',
                    path: 'E-Commerce-API',
                },
            },
            {
                nodeKey: 'legacy_services',
                title: 'Create services directory',
                instruction: 'Create services at the project root.',
                dependencies: [],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopDirectory',
                    path: 'E-Commerce-API/services',
                },
            },
            ...requestedFiles.map(createFileTask),
        ],
    };

    const normalized = normalizePlan(completePlan, {goalPrompt});
    const normalizedPaths = normalized.tasks.flatMap((task) => (
        Array.isArray(task.toolInput?.files)
            ? task.toolInput.files.map((file) => file.path)
            : task.toolInput?.path ? [task.toolInput.path] : []
    ));

    assert.equal(validatePlan(completePlan, {goalPrompt}).success, true);
    for (const filePath of requestedFiles) {
        assert.equal(normalizedPaths.includes(`E-Commerce-API/${filePath}`), true, filePath);
    }
    assert.equal(normalized.tasks.some((task) => (
        String(task.toolInput?.action || '').toLowerCase() === 'deletedesktoppath'
    )), false);
    assert.equal(normalized.tasks.some((task) => (
        String(task.toolInput?.path || '').toLowerCase() === 'e-commerce-api/services'
    )), false);

    const incompletePlan = {
        ...completePlan,
        tasks: completePlan.tasks.slice(0, 2),
    };
    const incompleteValidation = validatePlan(incompletePlan, {goalPrompt});
    assert.equal(incompleteValidation.success, false);
    assert.match(incompleteValidation.error.message, /database\/seed\.sql/);
});

test('completes missing explicit-tree files in smaller batches', async () => {
    const goalPrompt = `Create a Node.js project on my Desktop in a folder named "Batch-API".
Folder structure:
├── src/
│   ├── app.js
│   └── server.js
└── README.md`;
    const calls = [];
    const basePlan = {
        workflowTitle: 'Batch API',
        summary: 'Create the project.',
        tasks: [{
            nodeKey: 'create_project',
            title: 'Create project directory',
            instruction: 'Create Batch-API.',
            dependencies: [],
            assignedTool: 'fileManager',
            toolInput: {
                action: 'createDesktopDirectory',
                path: 'Batch-API',
            },
        }],
    };

    const completedPlan = await completeExplicitProjectTreePlan({
        basePlan,
        goalPrompt,
        generateStructure: async ({userPrompt}) => {
            calls.push(userPrompt);
            const paths = [...userPrompt.matchAll(/^- (.+)$/gm)].map((match) => match[1]);
            return {
                data: {
                    workflowTitle: 'Batch API',
                    summary: 'Create the project.',
                    tasks: paths.map((filePath, index) => ({
                        nodeKey: `generated_${index + 1}`,
                        title: `Create ${filePath}`,
                        instruction: `Create ${filePath}.`,
                        dependencies: [],
                        assignedTool: 'fileManager',
                        toolInput: {
                            action: 'createDesktopFile',
                            path: filePath,
                            content: '// generated content',
                        },
                    })),
                },
            };
        },
    });

    assert.equal(validatePlan(completedPlan, {goalPrompt}).success, true);
    assert.equal(calls.length, 1);
});

test('completes larger explicit trees in bounded concurrent batches', async () => {
    const goalPrompt = `Create a Node.js project on my Desktop in a folder named "Concurrent-API".
Folder structure:
├── src/
│   ├── app.js
│   ├── server.js
│   ├── config.js
│   ├── routes.js
│   ├── service.js
│   ├── model.js
│   └── validator.js`;
    const calls = [];
    let activeCalls = 0;
    let maxActiveCalls = 0;
    const basePlan = {
        workflowTitle: 'Concurrent API',
        summary: 'Create the project.',
        tasks: [{
            nodeKey: 'create_project',
            title: 'Create project directory',
            instruction: 'Create Concurrent-API.',
            dependencies: [],
            assignedTool: 'fileManager',
            toolInput: {
                action: 'createDesktopDirectory',
                path: 'Concurrent-API',
            },
        }],
    };

    const completedPlan = await completeExplicitProjectTreePlan({
        basePlan,
        goalPrompt,
        generateStructure: async ({userPrompt, maxModelAttempts, maxTransientRetries, timeoutMs}) => {
            assert.equal(maxModelAttempts, 2);
            assert.equal(maxTransientRetries, 1);
            assert.equal(timeoutMs, 60000);
            calls.push(userPrompt);
            activeCalls += 1;
            maxActiveCalls = Math.max(maxActiveCalls, activeCalls);
            await new Promise((resolve) => setTimeout(resolve, 5));
            const paths = [...userPrompt.matchAll(/^- (.+)$/gm)].map((match) => match[1]);
            activeCalls -= 1;
            return {
                data: {
                    workflowTitle: 'Concurrent API',
                    summary: 'Create the project.',
                    tasks: paths.map((filePath, index) => ({
                        nodeKey: `generated_${index + 1}`,
                        title: `Create ${filePath}`,
                        instruction: `Create ${filePath}.`,
                        dependencies: [],
                        assignedTool: 'fileManager',
                        toolInput: {
                            action: 'createDesktopFile',
                            path: filePath,
                            content: '// generated content',
                        },
                    })),
                },
            };
        },
    });

    assert.equal(validatePlan(completedPlan, {goalPrompt}).success, true);
    assert.equal(calls.length, 3);
    assert.equal(maxActiveCalls, 3);
});

test('falls back to single-file completion and resolves basename-only model paths', async () => {
    const goalPrompt = `Create a Node.js project on my Desktop in a folder named "Recovery-API".
Folder structure:
├── database/
│   ├── schema.sql
│   └── seed.sql
└── src/
    └── server.js`;
    const calls = [];
    const basePlan = {
        workflowTitle: 'Recovery API',
        summary: 'Create the project.',
        tasks: [{
            nodeKey: 'create_project',
            title: 'Create project directory',
            instruction: 'Create Recovery-API.',
            dependencies: [],
            assignedTool: 'fileManager',
            toolInput: {
                action: 'createDesktopDirectory',
                path: 'Recovery-API',
            },
        }],
    };

    const completedPlan = await completeExplicitProjectTreePlan({
        basePlan,
        goalPrompt,
        generateStructure: async ({userPrompt}) => {
            const paths = [...userPrompt.matchAll(/^- (.+)$/gm)].map((match) => match[1]);
            calls.push(paths);

            // Simulate a truncated multi-file response. The recovery pass
            // should retry these paths individually.
            if (paths.length > 1) {
                return {data: {workflowTitle: 'Recovery API', summary: 'Create the project.', tasks: []}};
            }

            return {
                data: {
                    workflowTitle: 'Recovery API',
                    summary: 'Create the project.',
                    tasks: [{
                        assignedTool: 'fileManager',
                        toolInput: {
                            action: 'createDesktopFile',
                            fileName: paths[0].split('/').pop(),
                            content: '// generated content',
                        },
                    }],
                },
            };
        },
    });

    assert.equal(validatePlan(completedPlan, {goalPrompt}).success, true);
    assert.equal(calls.some((paths) => paths.length === 3), true);
    assert.equal(calls.filter((paths) => paths.length === 1).length, 3);
});

test('creates package.json before npm install for a new Desktop Node project', () => {
    const goalPrompt = 'Create a new Node.js project from scratch directly on my Desktop in a folder named "Staff".';
    const normalized = normalizePlan({
        workflowTitle: 'Staff project',
        summary: 'Create the project.',
        tasks: [
            {
                nodeKey: 'create_staff',
                title: 'Create Staff directory',
                instruction: 'Create the Staff directory on the Desktop.',
                dependencies: [],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopDirectory',
                    path: 'Staff',
                },
            },
            {
                nodeKey: 'create_server',
                title: 'Create server.js',
                instruction: 'Create server.js.',
                dependencies: ['create_staff'],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopFile',
                    path: 'Staff/server.js',
                    content: 'console.log("ready");',
                },
            },
            {
                nodeKey: 'install_dependencies',
                title: 'Install dependencies',
                instruction: 'Install dependencies.',
                dependencies: ['create_staff'],
                assignedTool: 'executeCommand',
                toolInput: {
                    command: 'npm install',
                    cwd: 'Staff',
                    desktop: true,
                },
            },
        ],
    }, {goalPrompt});

    const packageTask = normalized.tasks.find((task) => (
        String(task.toolInput?.path || '').toLowerCase() === 'staff/package.json'
    ));
    const installTask = normalized.tasks.find((task) => task.nodeKey === 'install_dependencies');

    assert.ok(packageTask);
    assert.ok(installTask);
    assert.equal(installTask.dependencies.includes(packageTask.nodeKey), true);
});

test('keeps homepage image dependencies when the model adds a placeholder implicitly', () => {
    const goalPrompt = 'Create a new landing page index.html for a Student Management System on my Desktop in a folder named "E-Book".';
    const normalized = normalizePlan({
        workflowTitle: 'E-Book',
        summary: 'Create the landing page.',
        tasks: [
            {
                nodeKey: 'create_project',
                title: 'Create E-Book directory',
                instruction: 'Create the E-Book directory on the Desktop.',
                dependencies: [],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopDirectory',
                    path: 'E-Book',
                },
            },
            {
                nodeKey: 'create_index',
                title: 'Create index.html',
                instruction: 'Create the landing page index.html.',
                dependencies: ['create_project'],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopFile',
                    path: 'E-Book/index.html',
                    content: '<main><img src="{{imageUrl:homepage_product_image_1}}"></main>',
                },
            },
        ],
    }, {goalPrompt});

    const indexTask = normalized.tasks.find((task) => task.toolInput?.path === 'E-Book/index.html');
    const imageTask = normalized.tasks.find((task) => task.assignedTool === 'imageGenerator');

    assert.ok(indexTask);
    assert.ok(imageTask);
    assert.match(indexTask.toolInput.content, /\{\{imageUrl:[A-Za-z0-9_-]+\}\}/);
    assert.equal(indexTask.dependencies.includes(imageTask.nodeKey), true);
    assert.equal(imageTask.toolInput.outputMode, 'url');
});

test('normalizes existing homepage image tasks to remote URL mode', () => {
    const goalPrompt = 'Create a new e-commerce homepage index.html in a folder named "E-Mart" on my Desktop.';
    const normalized = normalizePlan({
        workflowTitle: 'E-Mart',
        summary: 'Create the homepage.',
        tasks: [
            {
                nodeKey: 'create_project',
                title: 'Create E-Mart directory',
                instruction: 'Create the E-Mart directory on the Desktop.',
                dependencies: [],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopDirectory',
                    path: 'E-Mart',
                },
            },
            {
                nodeKey: 'create_index',
                title: 'Create index.html',
                instruction: 'Create the e-commerce homepage index.html.',
                dependencies: ['create_project'],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopFile',
                    path: 'E-Mart/index.html',
                    content: '<main><img src="{{imageUrl:homepage_feature_image_1}}"></main>',
                },
            },
            {
                nodeKey: 'homepage_feature_image_1',
                title: 'Generate product image 1',
                instruction: 'Generate a product image for the homepage.',
                dependencies: ['create_project'],
                assignedTool: 'imageGenerator',
                toolInput: {
                    prompt: 'A product image for the E-Mart homepage',
                    outputMode: 'file',
                },
            },
        ],
    }, {goalPrompt});

    const imageTask = normalized.tasks.find((task) => task.nodeKey === 'homepage_feature_image_1');

    assert.ok(imageTask);
    assert.equal(imageTask.toolInput.outputMode, 'url');
});

test('uses web image search for homepage images requested from the internet', () => {
    const goalPrompt = 'Create an e-commerce homepage index.html for a bookstore on my Desktop and use book images from the internet.';
    const normalized = normalizePlan({
        workflowTitle: 'Bookstore',
        summary: 'Create the homepage.',
        tasks: [
            {
                nodeKey: 'create_project',
                title: 'Create Bookstore directory',
                instruction: 'Create the Bookstore directory on the Desktop.',
                dependencies: [],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopDirectory',
                    path: 'Bookstore',
                },
            },
            {
                nodeKey: 'create_index',
                title: 'Create index.html',
                instruction: 'Create the bookstore homepage index.html.',
                dependencies: ['create_project'],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopFile',
                    path: 'Bookstore/index.html',
                    content: '<main><img src="{{imageUrl:homepage_product_image_1}}"></main>',
                },
            },
        ],
    }, {goalPrompt});

    const imageTask = normalized.tasks.find((task) => task.assignedTool === 'webSearch');

    assert.ok(imageTask);
    assert.equal(imageTask.assignedTool, 'webSearch');
    assert.equal(imageTask.toolInput.imageSearch, true);
    assert.match(imageTask.toolInput.query, /site:unsplash\.com\/photos/);
});

test('preserves repair tasks when the user explicitly requests a GitHub push', () => {
    const goalPrompt = 'Fix the bug in Desktop/Testing-Kairo, run the tests, then push the changes directly to GitHub.';
    const normalized = normalizePlan({
        workflowTitle: 'Fix and publish Testing-Kairo',
        summary: 'Repair the project and publish the fix.',
        tasks: [
            {
                nodeKey: 'fix_auth',
                title: 'Fix auth middleware',
                instruction: 'Repair the broken auth middleware imports.',
                dependencies: [],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'createDesktopFile',
                    mode: 'update',
                    path: 'Testing-Kairo/auth.middleware.js',
                    content: 'module.exports = {};',
                },
            },
            {
                nodeKey: 'verify_tests',
                title: 'Run tests',
                instruction: 'Run the project tests.',
                dependencies: ['fix_auth'],
                assignedTool: 'executeCommand',
                toolInput: {
                    command: 'npm test',
                    cwd: 'Testing-Kairo',
                    desktop: true,
                },
            },
        ],
    }, {goalPrompt, localDestination: 'Desktop/Testing-Kairo'});

    const taskKeys = new Set(normalized.tasks.map((task) => task.nodeKey));
    const pushTask = normalized.tasks.find((task) => String(task.toolInput?.command || '').includes('git push'));
    const statusTask = normalized.tasks.find((task) => task.nodeKey === 'git_status_check');

    assert.equal(taskKeys.has('fix_auth'), true);
    assert.equal(taskKeys.has('verify_tests'), true);
    assert.ok(statusTask);
    assert.ok(pushTask);
    assert.equal(statusTask.dependencies.includes('verify_tests'), true);
    assert.equal(pushTask.dependencies.includes('git_commit_changes'), true);
});

test('keeps localhost repairs local without requiring a Git remote', () => {
    const goalPrompt = 'Diagnose and fix http://localhost:3000/api, then verify the local API response.';
    const normalized = normalizePlan({
        workflowTitle: 'Repair local E-Mart API',
        summary: 'Repair and verify the local API.',
        tasks: [
            {
                nodeKey: 'inspect_api',
                title: 'Inspect API entry',
                instruction: 'Inspect the API entry file.',
                dependencies: [],
                assignedTool: 'httpRequester',
                toolInput: {
                    method: 'GET',
                    url: 'http://localhost:3000/api',
                    allowFailure: true,
                },
            },
            {
                nodeKey: 'repair_api',
                title: 'Repair API entry',
                instruction: 'Repair the API entry route.',
                dependencies: ['inspect_api'],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'update',
                    path: 'E-Mart/app.js',
                    content: 'module.exports = {};',
                },
            },
        ],
    }, {goalPrompt, localDestination: 'Desktop/E-Mart'});

    const pushTasks = normalized.tasks.filter((task) => (
        String(task.toolInput?.command || '').toLowerCase().includes('git push')
    ));
    const localVerification = normalized.tasks.find((task) => task.nodeKey === 'verify_local_endpoint');

    assert.equal(pushTasks.length, 0);
    assert.ok(localVerification);
    assert.equal(localVerification.toolInput.url, 'http://localhost:3000/api');
});

test('does not duplicate localhost verification during repeated normalization', () => {
    const goalPrompt = 'Diagnose and fix http://localhost:3000/api, then verify the local API response.';
    const normalized = normalizePlan({
        workflowTitle: 'Repair local E-Mart API',
        summary: 'Repair and verify the local API.',
        tasks: [
            {
                nodeKey: 'inspect_api',
                title: 'Inspect API entry',
                instruction: 'Inspect the API entry file.',
                dependencies: [],
                assignedTool: 'httpRequester',
                toolInput: {
                    method: 'GET',
                    url: 'http://localhost:3000/api',
                    allowFailure: true,
                },
            },
            {
                nodeKey: 'repair_api',
                title: 'Repair API entry',
                instruction: 'Repair the API entry route.',
                dependencies: ['inspect_api'],
                assignedTool: 'fileManager',
                toolInput: {
                    action: 'update',
                    path: 'E-Mart/app.js',
                    content: 'module.exports = {};',
                },
            },
            {
                nodeKey: 'verify_local_endpoint',
                title: 'Verify local API endpoint',
                instruction: 'Verify the local API response.',
                dependencies: ['repair_api'],
                assignedTool: 'httpRequester',
                toolInput: {
                    method: 'GET',
                    url: 'http://localhost:3000/api',
                    expectedStatus: 200,
                    failOnStatus: true,
                },
            },
        ],
    }, {goalPrompt, localDestination: 'Desktop/E-Mart'});

    assert.equal(
        normalized.tasks.filter((task) => task.nodeKey === 'verify_local_endpoint').length,
        1,
    );
});
