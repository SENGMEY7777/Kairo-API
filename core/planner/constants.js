'use strict';

// Shared planner configuration. Keeping these values in one module prevents
// normalization rules from silently drifting between planner features.
const TOOL_MAP = {
    executecommand: 'executeCommand',
    execute_command: 'executeCommand',
    command: 'executeCommand',
    bash: 'executeCommand',
    shell: 'executeCommand',
    filemanager: 'fileManager',
    file_manager: 'fileManager',
    file: 'fileManager',
    websearch: 'webSearch',
    web_search: 'webSearch',
    search: 'webSearch',
    databaseconnector: 'databaseConnector',
    database_connector: 'databaseConnector',
    sql: 'databaseConnector',
    httprequester: 'httpRequester',
    http_requester: 'httpRequester',
    http: 'httpRequester',
    api: 'httpRequester',
    sshrequester: 'sshRequester',
    ssh_requester: 'sshRequester',
    ssh: 'sshRequester',
    remotecommand: 'sshRequester',
    remote_command: 'sshRequester',
    remoteshell: 'sshRequester',
    remote_shell: 'sshRequester',
    imagegenerator: 'imageGenerator',
    image_generator: 'imageGenerator',
    image: 'imageGenerator',
};

const LOCAL_DESKTOP_OUTPUT_ENABLED = String(process.env.NODE_ENV || 'development').trim().toLowerCase() !== 'production'
    && String(process.env.LOCAL_DESKTOP_OUTPUT || '').trim().toLowerCase() === 'true';

const DIRECTORY_ACTIONS = new Set([
    'mkdir',
    'createdirectory',
    'create_directory',
    'createdesktopdirectory',
    'create_desktop_directory',
]);

const DESKTOP_FILE_ACTION = 'createDesktopFile';
const DESKTOP_FILES_ACTION = 'createDesktopFiles';
const FILE_WRITE_ACTIONS = new Set([
    'create',
    'write',
    'update',
    'append',
    'createfile',
    'createfiles',
    'writefile',
    'writefiles',
    'updatefile',
    'appendfile',
]);

const IMAGE_GENERATOR_TOOL = 'imageGenerator';
const REMOTE_IMAGE_SEARCH_TOOL = 'webSearch';
const PRODUCT_COUNT_WORDS = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
};

const IMAGE_INTENT_PATTERN = /\b(?:generate|create|draw|design|make|render)\b[\s\S]{0,120}\b(?:image|logo|icon|banner|illustration|artwork|picture|poster)\b/i;
const IMAGE_KEYWORD_PATTERN = /\b(?:image|logo|icon|banner|illustration|artwork|picture|poster)\b/i;
const IMAGE_URL_INTENT_PATTERN = /\b(?:image|images|photo|photos|picture|pictures|logo|logos|icon|icons|banner|banners|asset|assets)\b[\s\S]{0,100}\b(?:url|urls|link|links|remote|external|cdn)\b|\b(?:use|using|with|from)\s+(?:an?\s+)?(?:image|logo|icon|banner)?\s*(?:url|urls|link|links)\b/i;
const INTERNET_IMAGE_INTENT_PATTERN = /\b(?:image|images|photo|photos|picture|pictures|logo|logos|icon|icons|banner|banners|asset|assets)\b[\s\S]{0,100}\b(?:internet|web|online|unsplash|pexels|stock|external|remote|cdn)\b|\b(?:from|on|via|using)\s+(?:the\s+)?(?:internet|web|online|unsplash|pexels|stock)\b/i;
const DESKTOP_ASSET_INTENT_PATTERN = /\b(?:list|read|inspect|scan|find|load|use|utili[sz]e|map|import|copy)\b[\s\S]{0,120}\b(?:asset|image|banner|product|file|folder|directory)\b/i;
const LOCAL_DESTINATION_PATH_PATTERN = /\b(?:desktop|downloads?)[\\/]+([A-Za-z0-9._-]+(?:[\\/][A-Za-z0-9._-]+)*)/i;
const DESKTOP_PATH_PATTERN = /(?:~[\\/]\s*|\/Users\/[^\s/'"`]+[\\/])?Desktop[\\/]+([^\s'"`]+(?:[\\/][^\s'"`]+)*)/i;

module.exports = {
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
};
