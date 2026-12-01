const express = require('express');
const router = express.Router();
const examPdfController = require('../controllers/examPdfController');

router.get('/', examPdfController.getSubcategoriesHandler);

module.exports = router;
