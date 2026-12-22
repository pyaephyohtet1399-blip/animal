const express = require('express');
const analyticsController = require('../controllers/analyticsController');

const router = express.Router();

router.get('/anomalies', analyticsController.anomalies);
router.get('/risk-map', analyticsController.riskMap);
router.get('/trends', analyticsController.trends);
router.get('/forecast', analyticsController.forecast);
router.get('/compare', analyticsController.compare);

module.exports = router;
