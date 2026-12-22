'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const projectRoot = path.resolve(__dirname, '..');
const scanRoots = [
    'app.js',
    'configs',
    'controllers',
    'core',
    'helpers',
    'middleware',
    'models',
    'repositories',
    'routes',
    'services',
    'tools',
    'utils',
    'validators',
    'test',
];

const ignoredDirectories = new Set([
    'node_modules',
    '.git',
    'workspaces',
    'coverage',
    'dist',
    'build',
]);

const collectJavaScriptFiles = (entryPath, files = []) => {
    const absolutePath = path.join(projectRoot, entryPath);
    if (!fs.existsSync(absolutePath)) return files;

    const stats = fs.statSync(absolutePath);
    if (stats.isFile()) {
        if (absolutePath.endsWith('.js')) files.push(absolutePath);
        return files;
    }

    for (const entry of fs.readdirSync(absolutePath, {withFileTypes: true})) {
        if (entry.isDirectory() && ignoredDirectories.has(entry.name)) continue;
        collectJavaScriptFiles(path.join(entryPath, entry.name), files);
    }

    return files;
};

const files = [...new Set(scanRoots.flatMap((entry) => collectJavaScriptFiles(entry)))].sort();
const failures = [];

for (const filePath of files) {
    const result = spawnSync(process.execPath, ['--check', filePath], {
        cwd: projectRoot,
        encoding: 'utf8',
    });

    if (result.status !== 0) {
        failures.push({
            filePath: path.relative(projectRoot, filePath),
            output: `${result.stdout || ''}${result.stderr || ''}`.trim(),
        });
    }
}

if (failures.length > 0) {
    console.error(`JavaScript quality check failed for ${failures.length} file(s):`);
    for (const failure of failures) {
        console.error(`\n${failure.filePath}\n${failure.output}`);
    }
    process.exitCode = 1;
} else {
    console.log(`JavaScript quality check passed for ${files.length} file(s).`);
}
