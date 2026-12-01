function fitLine(rows) {
  const origin = new Date(rows[0].measuredAt).getTime();
  const x = rows.map(row => (new Date(row.measuredAt).getTime() - origin) / 86400000);
  const y = rows.map(row => Number(row.waterLevelPercent));
  const meanX = x.reduce((sum, value) => sum + value, 0) / x.length;
  const meanY = y.reduce((sum, value) => sum + value, 0) / y.length;
  const sxx = x.reduce((sum, value) => sum + (value - meanX) ** 2, 0);
  const slope = sxx ? x.reduce((sum, value, index) => sum + (value - meanX) * (y[index] - meanY), 0) / sxx : 0;
  const intercept = meanY - slope * meanX;
  const residuals = y.map((value, index) => value - (intercept + slope * x[index]));
  const residualStdError = x.length > 2 ? Math.sqrt(residuals.reduce((sum, value) => sum + value ** 2, 0) / (x.length - 2)) : null;
  return { origin, meanX, sxx, slope, intercept, residualStdError };
}

function predict(model, date, sampleSize) {
  const x = (new Date(date).getTime() - model.origin) / 86400000;
  const value = model.intercept + model.slope * x;
  if (model.residualStdError == null || !Number.isFinite(model.residualStdError)) return { value, lower95: null, upper95: null };
  // Approximate two-sided 95% prediction interval (1.96 standard errors).
  // It describes a future individual reading under independent, normal residuals.
  const leverage = 1 + 1 / sampleSize + (model.sxx ? ((x - model.meanX) ** 2) / model.sxx : 0);
  const margin = 1.96 * model.residualStdError * Math.sqrt(leverage);
  return { value, lower95: value - margin, upper95: value + margin };
}

function evaluateForecast(rows) {
  const errors = [];
  let covered = 0;
  let intervals = 0;
  for (let index = 3; index < rows.length; index += 1) {
    const training = rows.slice(0, index);
    const model = fitLine(training);
    const forecast = predict(model, rows[index].measuredAt, training.length);
    const actual = Number(rows[index].waterLevelPercent);
    errors.push(actual - forecast.value);
    if (forecast.lower95 != null) {
      intervals += 1;
      if (actual >= forecast.lower95 && actual <= forecast.upper95) covered += 1;
    }
  }
  const mae = errors.length ? errors.reduce((sum, value) => sum + Math.abs(value), 0) / errors.length : null;
  const rmse = errors.length ? Math.sqrt(errors.reduce((sum, value) => sum + value ** 2, 0) / errors.length) : null;
  return { backtestCount: errors.length, maePercentPoints: mae == null ? null : Number(mae.toFixed(2)), rmsePercentPoints: rmse == null ? null : Number(rmse.toFixed(2)), intervalCoveragePercent: intervals ? Number((100 * covered / intervals).toFixed(1)) : null, coverageCount: intervals };
}

function buildWaterForecast(rows, thresholdPercent) {
  const validation = evaluateForecast(rows);
  if (rows.length < 3) return { trend: 'INSUFFICIENT_DATA', slopePercentPerDay: null, daysUntilThreshold: null, forecast30Day: null, observations: rows.length, ...validation, recommendation: 'Record at least three dated manual measurements before fitting the trend.' };
  const model = fitLine(rows);
  const latest = rows[rows.length - 1];
  const level = Number(latest.waterLevelPercent);
  const threshold = Number(thresholdPercent || 20);
  const days = model.slope < -0.02 ? Math.max(0, Math.ceil((level - threshold) / -model.slope)) : null;
  const futureDate = new Date(new Date(latest.measuredAt).getTime() + 30 * 86400000);
  const predicted = predict(model, futureDate, rows.length);
  const trend = model.slope < -0.02 ? 'DECLINING' : model.slope > 0.02 ? 'RISING' : 'STABLE';
  const risk = level <= threshold ? 'LOW_NOW' : days !== null && days <= 30 ? 'SHORTAGE_RISK' : trend === 'DECLINING' ? 'WATCH' : 'NO_CURRENT_RISK';
  return {
    trend, slopePercentPerDay: Number(model.slope.toFixed(3)), daysUntilThreshold: days,
    forecast30Day: { pointEstimatePercent: Number(predicted.value.toFixed(1)), lower95Percent: predicted.lower95 == null ? null : Number(predicted.lower95.toFixed(1)), upper95Percent: predicted.upper95 == null ? null : Number(predicted.upper95.toFixed(1)) },
    risk, waterLevelPercent: level, lastMeasuredAt: latest.measuredAt, observations: rows.length,
    spanDays: Math.round((new Date(latest.measuredAt) - new Date(rows[0].measuredAt)) / 86400000), ...validation,
    recommendation: risk === 'LOW_NOW' ? 'The latest measurement is at or below the configured threshold; arrange an inspection and review supply.' : risk === 'SHORTAGE_RISK' ? 'The fitted trend reaches the threshold within 30 days; review distribution plans and continue measurement.' : trend === 'DECLINING' ? 'Continue frequent manual measurements and monitor the decline.' : 'Continue routine manual monitoring.'
  };
}

module.exports = { buildWaterForecast };
