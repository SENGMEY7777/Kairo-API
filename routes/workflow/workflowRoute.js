const router = require('express').Router();

const workflowController = require('../../controllers/workflow/workflowController');
const isLogin = require('../../middleware/authenticate');
const { requirePermission } = require('../../middleware/authorize');
const {workflowReadLimiter, workflowRunLimiter} = require('../../middleware/rateLimiters');
const validate = require('../../middleware/validate');
const {validateParams} = require('../../middleware/validate');
const {
    workflowCreateSchema,
    runWorkflowSchema,
    resumeWorkflowSchema,
    workflowRunParamsSchema,
} = require('../../validators/workflow/workflowValidator');

router.post('/create', isLogin, requirePermission('create'), validate(workflowCreateSchema), workflowController.create);
router.get('/listWorkflows', isLogin, requirePermission('read'), workflowController.list);

// Workflow Runs
router.post(
    '/run',
    isLogin,
    requirePermission('create'),
    workflowRunLimiter,
    validate(runWorkflowSchema),
    workflowController.runWorkflow,
);
router.post(
    '/run/stream',
    isLogin,
    requirePermission('create'),
    workflowRunLimiter,
    validate(runWorkflowSchema),
    workflowController.runWorkflowStream,
);
router.post(
    '/run/:runId',
    isLogin,
    requirePermission('update'),
    workflowRunLimiter,
    validateParams(workflowRunParamsSchema),
    validate(resumeWorkflowSchema),
    workflowController.runWorkflow,
);
router.get('/runs', isLogin, requirePermission('read'), workflowController.listRuns);
router.post(
    '/runs/:runId/cancel',
    isLogin,
    requirePermission('update'),
    validateParams(workflowRunParamsSchema),
    workflowController.cancelWorkflow,
);
router.get(
    '/runs/:runId',
    isLogin,
    requirePermission('read'),
    workflowReadLimiter,
    validateParams(workflowRunParamsSchema),
    workflowController.getWorkflowRun,
);
router.delete(
    '/runs/:runId',
    isLogin,
    requirePermission('delete'),
    validateParams(workflowRunParamsSchema),
    workflowController.deleteWorkflowRun,
);

module.exports = router;
