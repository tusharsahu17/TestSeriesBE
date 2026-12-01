const express = require('express');
const router = express.Router();
const examCategoryController = require('../controllers/examCategoryController');
const { authenticateAdmin } = require('../middleware/authMiddleware');

router.get('/', examCategoryController.getAllExamCategoriesHandler);
router.post('/', authenticateAdmin, examCategoryController.createExamCategoryHandler);
router.put('/:id', authenticateAdmin, examCategoryController.updateExamCategoryHandler);
router.delete('/:id', authenticateAdmin, examCategoryController.deleteExamCategoryHandler);

module.exports = router;
