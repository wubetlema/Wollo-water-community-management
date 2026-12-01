const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const Community = sequelize.define('Community', {
  name: { type: DataTypes.STRING(120), allowNull: false },
  region: { type: DataTypes.STRING(120), allowNull: false },
  zone: { type: DataTypes.STRING(120) },
  woreda: { type: DataTypes.STRING(120) },
  kebele: { type: DataTypes.STRING(120) },
  annualMaintenanceBudget: { type: DataTypes.DECIMAL(12,2), validate: { min: 0 } },
  description: { type: DataTypes.TEXT },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
});

const User = sequelize.define('User', {
  fullName: { type: DataTypes.STRING(120), allowNull: false },
  email: { type: DataTypes.STRING(190), allowNull: false, unique: true, validate: { isEmail: true } },
  phone: { type: DataTypes.STRING(30) },
  passwordHash: { type: DataTypes.STRING(255), allowNull: false },
  role: { type: DataTypes.ENUM('ADMIN', 'COMMITTEE', 'TECHNICIAN', 'COMMUNITY'), allowNull: false, defaultValue: 'COMMUNITY' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  approvalStatus: { type: DataTypes.ENUM('PENDING', 'APPROVED', 'REJECTED'), allowNull: false, defaultValue: 'PENDING' },
  rejectionReason: { type: DataTypes.STRING(500) },
  tokenVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  approvedAt: { type: DataTypes.DATE },
  failedLoginAttempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  lockedUntil: { type: DataTypes.DATE },
  emailVerified: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  emailVerificationTokenHash: { type: DataTypes.STRING(64) },
  emailVerificationExpiresAt: { type: DataTypes.DATE },
  emailVerifiedAt: { type: DataTypes.DATE },
  recoveryCodes: { type: DataTypes.JSON },
  resubmissionCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  expiresAt: { type: DataTypes.DATE }
});

const WaterPoint = sequelize.define('WaterPoint', {
  name: { type: DataTypes.STRING(160), allowNull: false },
  type: { type: DataTypes.ENUM('BOREHOLE', 'SPRING', 'HAND_PUMP', 'RESERVOIR', 'PUBLIC_TAP', 'OTHER'), allowNull: false },
  location: { type: DataTypes.STRING(255), allowNull: false },
  latitude: { type: DataTypes.DECIMAL(10, 7) },
  longitude: { type: DataTypes.DECIMAL(10, 7) },
  manufacturer: { type: DataTypes.STRING(120) },
  modelName: { type: DataTypes.STRING(120) },
  serialNumber: { type: DataTypes.STRING(120) },
  installationDate: { type: DataTypes.DATEONLY },
  warrantyExpiresAt: { type: DataTypes.DATEONLY },
  maintenanceIntervalDays: { type: DataTypes.INTEGER, validate: { min: 1, max: 3650 } },
  nextMaintenanceAt: { type: DataTypes.DATE },
  status: { type: DataTypes.ENUM('OPERATIONAL', 'MAINTENANCE', 'INACTIVE', 'PERMANENTLY_CLOSED'), allowNull: false, defaultValue: 'OPERATIONAL' },
  statusReason: { type: DataTypes.STRING(1000) },
  statusChangedAt: { type: DataTypes.DATE },
  statusChangedById: { type: DataTypes.INTEGER },
  restorationConfirmedAt: { type: DataTypes.DATE },
  restorationConfirmedById: { type: DataTypes.INTEGER },
  waterLevelPercent: { type: DataTypes.INTEGER, validate: { min: 0, max: 100 } },
  lowWaterThresholdPercent: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 20, validate: { min: 0, max: 100 } },
  householdCapacity: { type: DataTypes.INTEGER, validate: { min: 1 } },
  notes: { type: DataTypes.TEXT },
  lastInspectedAt: { type: DataTypes.DATE },
  waterSafetyStatus: { type: DataTypes.ENUM('UNKNOWN','DO_NOT_USE','RETEST_REQUIRED','VERIFIED_SAFE'), allowNull: false, defaultValue: 'UNKNOWN' },
  waterSafetyReason: { type: DataTypes.STRING(1000) },
  waterSafetyChangedAt: { type: DataTypes.DATE },
  waterSafetyChangedById: { type: DataTypes.INTEGER },
  referenceNumber: { type: DataTypes.STRING(32), unique: true },
  photos: { type: DataTypes.JSON },
  documents: { type: DataTypes.JSON },
  ownerName: { type: DataTypes.STRING(160) },
  responsibleOrganization: { type: DataTypes.STRING(160) },
  technicalSpecs: { type: DataTypes.JSON }
});

const DistributionSchedule = sequelize.define('DistributionSchedule', {
  startsAt: { type: DataTypes.DATE, allowNull: false },
  endsAt: { type: DataTypes.DATE, allowNull: false },
  groupName: { type: DataTypes.STRING(160), allowNull: false },
  householdCount: { type: DataTypes.INTEGER, validate: { min: 0 } },
  status: { type: DataTypes.ENUM('SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'), allowNull: false, defaultValue: 'SCHEDULED' },
  startedAt: { type: DataTypes.DATE },
  completedAt: { type: DataTypes.DATE },
  notes: { type: DataTypes.TEXT },
  cancellationReason: { type: DataTypes.STRING(1000) },
  cancelledAt: { type: DataTypes.DATE },
  cancelledById: { type: DataTypes.INTEGER }
});

const DistributionRecord = sequelize.define('DistributionRecord', {
  distributedLitres: { type: DataTypes.DECIMAL(12, 2), validate: { min: 0 } },
  householdCount: { type: DataTypes.INTEGER, validate: { min: 0 } },
  recordedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  responsibleOperatorId: { type: DataTypes.INTEGER },
  notes: { type: DataTypes.TEXT },
  idempotencyKey: { type: DataTypes.STRING(100) }
});

const WaterLevelMeasurement = sequelize.define('WaterLevelMeasurement', {
  waterLevelPercent: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 0, max: 100 } },
  measuredAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  clientOperationId: { type: DataTypes.STRING(36) },
  source: { type: DataTypes.ENUM('MANUAL', 'SENSOR'), allowNull: false, defaultValue: 'MANUAL' },
  sensorId: { type: DataTypes.INTEGER },
  suspicious: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  duplicateOfId: { type: DataTypes.INTEGER },
  verifiedById: { type: DataTypes.INTEGER },
  verifiedAt: { type: DataTypes.DATE },
  notes: { type: DataTypes.TEXT }
});

const Sensor = sequelize.define('Sensor', {
  name: { type: DataTypes.STRING(120), allowNull: false },
  sensorType: { type: DataTypes.ENUM('WATER_LEVEL', 'FLOW', 'QUALITY'), allowNull: false, defaultValue: 'WATER_LEVEL' },
  status: { type: DataTypes.ENUM('ACTIVE', 'MAINTENANCE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },
  serialNumber: { type: DataTypes.STRING(120) },
  firmware: { type: DataTypes.STRING(60) },
  lastCalibrationAt: { type: DataTypes.DATE },
  nextCalibrationAt: { type: DataTypes.DATE },
  notes: { type: DataTypes.TEXT }
});

const LabReport = sequelize.define('LabReport', {
  sampleId: { type: DataTypes.STRING(64), allowNull: false, unique: true },
  labName: { type: DataTypes.STRING(160), allowNull: false },
  labAccreditation: { type: DataTypes.STRING(160) },
  collectedAt: { type: DataTypes.DATE, allowNull: false },
  collectedLocation: { type: DataTypes.STRING(255) },
  equipment: { type: DataTypes.STRING(200) },
  method: { type: DataTypes.STRING(200) },
  parameters: { type: DataTypes.JSON, allowNull: false },
  results: { type: DataTypes.JSON, allowNull: false },
  assessment: { type: DataTypes.ENUM('SAFE', 'UNSAFE', 'INCONCLUSIVE'), allowNull: false },
  assessorQualification: { type: DataTypes.STRING(200), allowNull: false },
  reviewerQualification: { type: DataTypes.STRING(200) },
  verificationStatus: { type: DataTypes.ENUM('PENDING', 'VERIFIED', 'REJECTED'), allowNull: false, defaultValue: 'PENDING' },
  verifiedById: { type: DataTypes.INTEGER },
  verifiedAt: { type: DataTypes.DATE },
  verificationNotes: { type: DataTypes.TEXT },
  attachmentUrl: { type: DataTypes.STRING(500) },
  followUpDueAt: { type: DataTypes.DATE },
  escalatedAt: { type: DataTypes.DATE },
  escalatedTo: { type: DataTypes.STRING(200) },
  notes: { type: DataTypes.TEXT },
  communityId: { type: DataTypes.INTEGER, allowNull: false },
  recordedById: { type: DataTypes.INTEGER }
});

const WaterTanker = sequelize.define('WaterTanker', {
  registrationNumber: { type: DataTypes.STRING(40), allowNull: false, unique: true },
  capacityLitres: { type: DataTypes.DECIMAL(12, 2), allowNull: false, validate: { min: 1 } },
  driverName: { type: DataTypes.STRING(120) },
  driverPhone: { type: DataTypes.STRING(30) },
  status: { type: DataTypes.ENUM('AVAILABLE', 'ON_ROUTE', 'MAINTENANCE', 'INACTIVE'), allowNull: false, defaultValue: 'AVAILABLE' },
  notes: { type: DataTypes.TEXT },
  communityId: { type: DataTypes.INTEGER, allowNull: false }
});

const TankerDelivery = sequelize.define('TankerDelivery', {
  routeName: { type: DataTypes.STRING(160) },
  departureLitres: { type: DataTypes.DECIMAL(12, 2), validate: { min: 0 } },
  arrivalLitres: { type: DataTypes.DECIMAL(12, 2), validate: { min: 0 } },
  deliveredLitres: { type: DataTypes.DECIMAL(12, 2), allowNull: false, validate: { min: 0 } },
  lossesLitres: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0, validate: { min: 0 } },
  departedAt: { type: DataTypes.DATE },
  arrivedAt: { type: DataTypes.DATE },
  beneficiaryConfirmed: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  beneficiaryName: { type: DataTypes.STRING(120) },
  signature: { type: DataTypes.TEXT },
  deliveryLocation: { type: DataTypes.STRING(255) },
  latitude: { type: DataTypes.DECIMAL(10, 7) },
  longitude: { type: DataTypes.DECIMAL(10, 7) },
  notes: { type: DataTypes.TEXT },
  communityId: { type: DataTypes.INTEGER, allowNull: false },
  driverId: { type: DataTypes.INTEGER }
});

const WaterQualityInspection = sequelize.define('WaterQualityInspection', {
  testDate: { type: DataTypes.DATE, allowNull: false },
  performedBy: { type: DataTypes.STRING(160), allowNull: false },
  assessorQualification: { type: DataTypes.STRING(200), allowNull: false },
  parameters: { type: DataTypes.JSON, allowNull: false },
  results: { type: DataTypes.JSON, allowNull: false },
  assessment: { type: DataTypes.ENUM('SAFE','UNSAFE','INCONCLUSIVE'), allowNull: false },
  verificationStatus: { type: DataTypes.ENUM('PENDING','VERIFIED','REJECTED'), allowNull: false, defaultValue: 'PENDING' },
  verifiedById: { type: DataTypes.INTEGER },
  verifiedAt: { type: DataTypes.DATE },
  verificationNotes: { type: DataTypes.TEXT },
  reviewerQualification: { type: DataTypes.STRING(200) },
  notes: { type: DataTypes.TEXT },
  testType: { type: DataTypes.ENUM('SENSOR', 'FIELD_TEST', 'LAB'), allowNull: false, defaultValue: 'FIELD_TEST' },
  collectedAt: { type: DataTypes.DATE },
  labName: { type: DataTypes.STRING(160) },
  labReference: { type: DataTypes.STRING(120) },
  units: { type: DataTypes.JSON },
  attachments: { type: DataTypes.JSON },
  followUpDueAt: { type: DataTypes.DATE },
  outOfRange: { type: DataTypes.JSON }
});

const WaterPointInspection = sequelize.define('WaterPointInspection', {
  clientOperationId: { type: DataTypes.STRING(36) },
  inspectedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  overallCondition: { type: DataTypes.ENUM('GOOD','FAIR','POOR'), allowNull: false },
  functionality: { type: DataTypes.ENUM('OPERATIONAL','LIMITED','NON_FUNCTIONAL'), allowNull: false },
  cleanliness: { type: DataTypes.ENUM('GOOD','FAIR','POOR'), allowNull: false },
  accessibility: { type: DataTypes.ENUM('GOOD','FAIR','POOR'), allowNull: false },
  sanitation: { type: DataTypes.ENUM('GOOD','FAIR','POOR'), allowNull: false },
  followUpDueAt: { type: DataTypes.DATE },
  notes: { type: DataTypes.TEXT }
});

const CommunityReport = sequelize.define('CommunityReport', {
  title: { type: DataTypes.STRING(180), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: false },
  type: { type: DataTypes.ENUM('SHORTAGE', 'SUPPLY_ISSUE', 'LEAK', 'DAMAGE', 'WATER_QUALITY_CONCERN', 'OTHER'), allowNull: false },
  status: { type: DataTypes.ENUM('OPEN', 'UNDER_REVIEW', 'ASSIGNED', 'RESOLVED'), allowNull: false, defaultValue: 'OPEN' },
  priority: { type: DataTypes.ENUM('LOW', 'NORMAL', 'HIGH', 'URGENT'), allowNull: false, defaultValue: 'NORMAL' },
  reviewNotes: { type: DataTypes.TEXT },
  reviewedAt: { type: DataTypes.DATE },
  resolvedAt: { type: DataTypes.DATE },
  resolutionEvidence: { type: DataTypes.TEXT },
  attachments: { type: DataTypes.JSON },
  latitude: { type: DataTypes.DECIMAL(10, 7) },
  longitude: { type: DataTypes.DECIMAL(10, 7) },
  duplicateKey: { type: DataTypes.STRING(64) },
  clientOperationId: { type: DataTypes.STRING(36) },
  responseDueAt: { type: DataTypes.DATE },
  resolutionDueAt: { type: DataTypes.DATE },
  escalatedAt: { type: DataTypes.DATE },
  escalatedById: { type: DataTypes.INTEGER },
  escalationReason: { type: DataTypes.STRING(1000) },
  resolutionVerifiedAt: { type: DataTypes.DATE },
  resolutionVerifiedById: { type: DataTypes.INTEGER },
  reporterName: { type: DataTypes.STRING(120) },
  reporterPhone: { type: DataTypes.STRING(30) },
  resolutionNotes: { type: DataTypes.TEXT },
  referenceNumber: { type: DataTypes.STRING(32), unique: true },
  escalatedTo: { type: DataTypes.STRING(160) },
  satisfactionRating: { type: DataTypes.INTEGER, validate: { min: 1, max: 5 } },
  satisfactionAt: { type: DataTypes.DATE }
});

const ReportHistory = sequelize.define('ReportHistory', {
  action: { type: DataTypes.STRING(60), allowNull: false },
  fromStatus: { type: DataTypes.STRING(30) },
  toStatus: { type: DataTypes.STRING(30) },
  notes: { type: DataTypes.TEXT },
  details: { type: DataTypes.JSON }
});

const MaintenanceRequest = sequelize.define('MaintenanceRequest', {
  title: { type: DataTypes.STRING(180), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: false },
  priority: { type: DataTypes.ENUM('LOW', 'NORMAL', 'HIGH', 'URGENT'), allowNull: false, defaultValue: 'NORMAL' },
  status: { type: DataTypes.ENUM('OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'REJECTED', 'CANCELLED'), allowNull: false, defaultValue: 'OPEN' },
  resolutionNotes: { type: DataTypes.TEXT },
  resolvedAt: { type: DataTypes.DATE },
  rejectionReason: { type: DataTypes.STRING(1000) },
  cancellationReason: { type: DataTypes.STRING(1000) },
  dueAt: { type: DataTypes.DATE },
  completionRecorded: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  clientOperationId: { type: DataTypes.STRING(36) }
});

const MaintenanceRecord = sequelize.define('MaintenanceRecord', {
  workDescription: { type: DataTypes.TEXT, allowNull: false },
  partsUsed: { type: DataTypes.TEXT },
  completedAt: { type: DataTypes.DATE },
  cost: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0, validate: { min: 0 } },
  partsCost: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0, validate: { min: 0 } },
  laborCost: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0, validate: { min: 0 } },
  beforeStatus: { type: DataTypes.STRING(32) },
  afterStatus: { type: DataTypes.STRING(32) },
  notes: { type: DataTypes.TEXT },
  jobCardNumber: { type: DataTypes.STRING(32), unique: true },
  reportedProblem: { type: DataTypes.TEXT },
  diagnosis: { type: DataTypes.TEXT },
  requiredMaterials: { type: DataTypes.TEXT },
  repairProcedure: { type: DataTypes.TEXT },
  beforePhotos: { type: DataTypes.JSON },
  afterPhotos: { type: DataTypes.JSON },
  completionSignature: { type: DataTypes.TEXT },
  supervisorApprovedById: { type: DataTypes.INTEGER },
  supervisorApprovedAt: { type: DataTypes.DATE },
  supervisorNotes: { type: DataTypes.TEXT },
  qualityInspection: { type: DataTypes.JSON },
  downtimeMinutes: { type: DataTypes.INTEGER, validate: { min: 0 } },
  startLatitude: { type: DataTypes.DECIMAL(10, 7) },
  startLongitude: { type: DataTypes.DECIMAL(10, 7) },
  endLatitude: { type: DataTypes.DECIMAL(10, 7) },
  endLongitude: { type: DataTypes.DECIMAL(10, 7) }
});

const SparePart = sequelize.define('SparePart', {
  name: { type: DataTypes.STRING(160), allowNull: false },
  sku: { type: DataTypes.STRING(80) },
  unit: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'piece' },
  quantity: { type: DataTypes.DECIMAL(12,2), allowNull: false, defaultValue: 0, validate: { min: 0 } },
  reorderLevel: { type: DataTypes.DECIMAL(12,2), allowNull: false, defaultValue: 0, validate: { min: 0 } },
  unitCost: { type: DataTypes.DECIMAL(12,2), allowNull: false, defaultValue: 0, validate: { min: 0 } }
});

const SparePartUsage = sequelize.define('SparePartUsage', {
  quantity: { type: DataTypes.DECIMAL(12,2), allowNull: false, validate: { min: 0.01 } },
  unitCost: { type: DataTypes.DECIMAL(12,2), allowNull: false, validate: { min: 0 } },
  totalCost: { type: DataTypes.DECIMAL(12,2), allowNull: false, validate: { min: 0 } }
});

const Supplier = sequelize.define('Supplier', {
  name: { type: DataTypes.STRING(160), allowNull: false },
  contactName: { type: DataTypes.STRING(120) },
  phone: { type: DataTypes.STRING(30) },
  email: { type: DataTypes.STRING(190) },
  address: { type: DataTypes.STRING(255) },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  notes: { type: DataTypes.TEXT },
  communityId: { type: DataTypes.INTEGER, allowNull: false }
});

const PurchaseOrder = sequelize.define('PurchaseOrder', {
  orderNumber: { type: DataTypes.STRING(32), allowNull: false, unique: true },
  status: { type: DataTypes.ENUM('DRAFT', 'ORDERED', 'RECEIVED', 'CANCELLED'), allowNull: false, defaultValue: 'DRAFT' },
  orderedAt: { type: DataTypes.DATE },
  expectedAt: { type: DataTypes.DATE },
  receivedAt: { type: DataTypes.DATE },
  totalCost: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0, validate: { min: 0 } },
  items: { type: DataTypes.JSON },
  communityId: { type: DataTypes.INTEGER, allowNull: false },
  createdById: { type: DataTypes.INTEGER },
  notes: { type: DataTypes.TEXT }
});

const Announcement = sequelize.define('Announcement', {
  title: { type: DataTypes.STRING(180), allowNull: false },
  body: { type: DataTypes.TEXT, allowNull: false },
  category: { type: DataTypes.ENUM('SERVICE_UPDATE', 'COMMUNITY_UPDATE', 'REMINDER'), allowNull: false, defaultValue: 'COMMUNITY_UPDATE' },
  publishedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  expiresAt: { type: DataTypes.DATE }
});

const CommunityFeedback = sequelize.define('CommunityFeedback', {
  title: { type: DataTypes.STRING(180), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: false },
  type: { type: DataTypes.ENUM('SATISFACTION_SURVEY','COMPLAINT','SERVICE_RATING','PARTICIPATION','OTHER'), allowNull: false, defaultValue: 'SATISFACTION_SURVEY' },
  rating: { type: DataTypes.INTEGER, validate: { min: 1, max: 5 } },
  isAnonymous: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  status: { type: DataTypes.ENUM('OPEN','UNDER_REVIEW','RESOLVED','CLOSED'), allowNull: false, defaultValue: 'OPEN' },
  priority: { type: DataTypes.ENUM('LOW','NORMAL','HIGH','URGENT'), allowNull: false, defaultValue: 'NORMAL' },
  responseNotes: { type: DataTypes.TEXT },
  resolvedAt: { type: DataTypes.DATE },
  resolvedById: { type: DataTypes.INTEGER },
  communityId: { type: DataTypes.INTEGER, allowNull: false },
  waterPointId: { type: DataTypes.INTEGER },
  submittedById: { type: DataTypes.INTEGER },
  submittedByName: { type: DataTypes.STRING(120) },
  submittedByPhone: { type: DataTypes.STRING(30) },
  latitude: { type: DataTypes.DECIMAL(10, 7) },
  longitude: { type: DataTypes.DECIMAL(10, 7) },
  followUpDueAt: { type: DataTypes.DATE }
});

const Household = sequelize.define('Household', {
  headOfHouseholdName: { type: DataTypes.STRING(120), allowNull: false },
  phone: { type: DataTypes.STRING(30) },
  membersCount: { type: DataTypes.INTEGER, validate: { min: 1 }, defaultValue: 1 },
  waterPointId: { type: DataTypes.INTEGER },
  communityId: { type: DataTypes.INTEGER, allowNull: false },
  registeredById: { type: DataTypes.INTEGER },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  notes: { type: DataTypes.TEXT },
  householdNumber: { type: DataTypes.STRING(32), unique: true },
  latitude: { type: DataTypes.DECIMAL(10, 7) },
  longitude: { type: DataTypes.DECIMAL(10, 7) },
  beneficiaryVerified: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  verifiedById: { type: DataTypes.INTEGER },
  verifiedAt: { type: DataTypes.DATE },
  vulnerability: { type: DataTypes.ENUM('NONE', 'LOW', 'MODERATE', 'HIGH', 'CRITICAL'), allowNull: false, defaultValue: 'NONE' },
  accessHistory: { type: DataTypes.JSON }
});

const HouseholdAccessLog = sequelize.define('HouseholdAccessLog', {
  accessType: { type: DataTypes.ENUM('SERVICE', 'INSPECTION', 'DELIVERY', 'OTHER'), allowNull: false, defaultValue: 'SERVICE' },
  accessDate: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  litres: { type: DataTypes.DECIMAL(12, 2) },
  notes: { type: DataTypes.TEXT },
  householdId: { type: DataTypes.INTEGER, allowNull: false }
});

const Notification = sequelize.define('Notification', {
  title: { type: DataTypes.STRING(180), allowNull: false },
  body: { type: DataTypes.TEXT, allowNull: false },
  readAt: { type: DataTypes.DATE },
  link: { type: DataTypes.STRING(255) }
});

const AuditLog = sequelize.define('AuditLog', {
  action: { type: DataTypes.STRING(100), allowNull: false },
  entityType: { type: DataTypes.STRING(80), allowNull: false },
  entityId: { type: DataTypes.INTEGER },
  details: { type: DataTypes.JSON },
  ipAddress: { type: DataTypes.STRING(48) }
});

const PasswordResetToken = sequelize.define('PasswordResetToken', {
  tokenHash: { type: DataTypes.STRING(64), allowNull: false, unique: true },
  expiresAt: { type: DataTypes.DATE, allowNull: false },
  usedAt: { type: DataTypes.DATE }
});

const AppSetting = sequelize.define('AppSetting', {
  key: { type: DataTypes.STRING(80), allowNull: false, unique: true },
  value: { type: DataTypes.JSON }
});

const Session = sequelize.define('Session', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  ipAddress: { type: DataTypes.STRING(48) },
  userAgent: { type: DataTypes.STRING(255) },
  lastSeenAt: { type: DataTypes.DATE },
  revokedAt: { type: DataTypes.DATE },
  expiresAt: { type: DataTypes.DATE, allowNull: false }
});

const QualifiedReviewer = sequelize.define('QualifiedReviewer', {
  qualificationType: { type: DataTypes.ENUM('PUBLIC_HEALTH_OFFICER','ENVIRONMENTAL_HEALTH_SPECIALIST','WATER_QUALITY_ANALYST','LAB_TECHNICIAN','OTHER'), allowNull: false },
  qualificationReference: { type: DataTypes.STRING(120), allowNull: false },
  publicHealthAuthority: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  approvedById: { type: DataTypes.INTEGER },
  approvedAt: { type: DataTypes.DATE },
  notes: { type: DataTypes.TEXT }
});

Community.hasMany(User, { as: 'users', foreignKey: 'communityId' }); User.belongsTo(Community, { as: 'community', foreignKey: 'communityId' });
Community.hasMany(WaterPoint, { as: 'waterPoints', foreignKey: 'communityId' }); WaterPoint.belongsTo(Community, { as: 'community', foreignKey: 'communityId' });
User.hasMany(WaterPoint, { as: 'createdWaterPoints', foreignKey: 'createdById' }); WaterPoint.belongsTo(User, { as: 'createdBy', foreignKey: 'createdById' });
Community.hasMany(DistributionSchedule, { as: 'schedules', foreignKey: 'communityId' }); DistributionSchedule.belongsTo(Community, { as: 'community', foreignKey: 'communityId' });
WaterPoint.hasMany(DistributionSchedule, { as: 'schedules', foreignKey: 'waterPointId' }); DistributionSchedule.belongsTo(WaterPoint, { as: 'waterPoint', foreignKey: 'waterPointId' });
User.hasMany(DistributionSchedule, { as: 'createdSchedules', foreignKey: 'createdById' }); DistributionSchedule.belongsTo(User, { as: 'createdBy', foreignKey: 'createdById' });
DistributionSchedule.hasMany(DistributionRecord, { as: 'records', foreignKey: 'scheduleId' }); DistributionRecord.belongsTo(DistributionSchedule, { as: 'schedule', foreignKey: 'scheduleId' });
User.hasMany(DistributionRecord, { as: 'distributionRecords', foreignKey: 'responsibleOperatorId' }); DistributionRecord.belongsTo(User, { as: 'responsibleOperator', foreignKey: 'responsibleOperatorId' });
WaterPoint.hasMany(WaterLevelMeasurement, { as: 'waterLevelMeasurements', foreignKey: 'waterPointId' }); WaterLevelMeasurement.belongsTo(WaterPoint, { as: 'waterPoint', foreignKey: 'waterPointId' });
User.hasMany(WaterLevelMeasurement, { as: 'recordedWaterLevels', foreignKey: 'recordedById' }); WaterLevelMeasurement.belongsTo(User, { as: 'recordedBy', foreignKey: 'recordedById' });
WaterPoint.hasMany(WaterQualityInspection, { as: 'qualityInspections', foreignKey: 'waterPointId' }); WaterQualityInspection.belongsTo(WaterPoint, { as: 'waterPoint', foreignKey: 'waterPointId' });
User.hasMany(WaterQualityInspection, { as: 'verifiedWaterQualityTests', foreignKey: 'verifiedById' }); WaterQualityInspection.belongsTo(User, { as: 'verifiedBy', foreignKey: 'verifiedById' });
Community.hasMany(WaterQualityInspection, { as: 'qualityInspections', foreignKey: 'communityId' }); WaterQualityInspection.belongsTo(Community, { as: 'community', foreignKey: 'communityId' });
User.hasMany(WaterQualityInspection, { as: 'qualityTestsRecorded', foreignKey: 'recordedById' }); WaterQualityInspection.belongsTo(User, { as: 'recordedBy', foreignKey: 'recordedById' });
WaterPoint.hasMany(WaterPointInspection, { as: 'inspections', foreignKey: 'waterPointId' }); WaterPointInspection.belongsTo(WaterPoint, { as: 'waterPoint', foreignKey: 'waterPointId' });
Community.hasMany(WaterPointInspection, { as: 'waterPointInspections', foreignKey: 'communityId' }); WaterPointInspection.belongsTo(Community, { as: 'community', foreignKey: 'communityId' });
User.hasMany(WaterPointInspection, { as: 'pointInspectionsRecorded', foreignKey: 'inspectorId' }); WaterPointInspection.belongsTo(User, { as: 'inspector', foreignKey: 'inspectorId' });
Community.hasMany(CommunityReport, { as: 'reports', foreignKey: 'communityId' }); CommunityReport.belongsTo(Community, { as: 'community', foreignKey: 'communityId' });
WaterPoint.hasMany(CommunityReport, { as: 'reports', foreignKey: 'waterPointId' }); CommunityReport.belongsTo(WaterPoint, { as: 'waterPoint', foreignKey: 'waterPointId' });
User.hasMany(CommunityReport, { as: 'submittedReports', foreignKey: 'reporterId' }); CommunityReport.belongsTo(User, { as: 'reporter', foreignKey: 'reporterId' });
User.hasMany(CommunityReport, { as: 'reviewedReports', foreignKey: 'reviewedById' }); CommunityReport.belongsTo(User, { as: 'reviewedBy', foreignKey: 'reviewedById' });
User.hasMany(CommunityReport, { as: 'assignedReports', foreignKey: 'assignedToId' }); CommunityReport.belongsTo(User, { as: 'assignedTo', foreignKey: 'assignedToId' });
CommunityReport.hasMany(ReportHistory, { as: 'history', foreignKey: 'reportId' }); ReportHistory.belongsTo(CommunityReport, { as: 'report', foreignKey: 'reportId' });
User.hasMany(ReportHistory, { as: 'reportHistoryEntries', foreignKey: 'actorId' }); ReportHistory.belongsTo(User, { as: 'actor', foreignKey: 'actorId' });
Community.hasMany(MaintenanceRequest, { as: 'maintenanceRequests', foreignKey: 'communityId' }); MaintenanceRequest.belongsTo(Community, { as: 'community', foreignKey: 'communityId' });
WaterPoint.hasMany(MaintenanceRequest, { as: 'maintenanceRequests', foreignKey: 'waterPointId' }); MaintenanceRequest.belongsTo(WaterPoint, { as: 'waterPoint', foreignKey: 'waterPointId' });
User.hasMany(MaintenanceRequest, { as: 'submittedMaintenance', foreignKey: 'requestedById' }); MaintenanceRequest.belongsTo(User, { as: 'requestedBy', foreignKey: 'requestedById' });
User.hasMany(MaintenanceRequest, { as: 'assignedMaintenance', foreignKey: 'assignedToId' }); MaintenanceRequest.belongsTo(User, { as: 'assignedTo', foreignKey: 'assignedToId' });
MaintenanceRequest.hasMany(MaintenanceRecord, { as: 'records', foreignKey: 'requestId' }); MaintenanceRecord.belongsTo(MaintenanceRequest, { as: 'request', foreignKey: 'requestId' });
Community.hasMany(SparePart, { as: 'spareParts', foreignKey: 'communityId' }); SparePart.belongsTo(Community, { as: 'community', foreignKey: 'communityId' });
WaterPoint.hasMany(SparePart, { as: 'spareParts', foreignKey: 'waterPointId' }); SparePart.belongsTo(WaterPoint, { as: 'waterPoint', foreignKey: 'waterPointId' });
MaintenanceRecord.hasMany(SparePartUsage, { as: 'inventoryParts', foreignKey: 'maintenanceRecordId' }); SparePartUsage.belongsTo(MaintenanceRecord, { as: 'maintenanceRecord', foreignKey: 'maintenanceRecordId' });
SparePart.hasMany(SparePartUsage, { as: 'usages', foreignKey: 'sparePartId' }); SparePartUsage.belongsTo(SparePart, { as: 'sparePart', foreignKey: 'sparePartId' });
User.hasMany(MaintenanceRecord, { as: 'maintenanceWork', foreignKey: 'technicianId' }); MaintenanceRecord.belongsTo(User, { as: 'technician', foreignKey: 'technicianId' });
Community.hasMany(Announcement, { as: 'announcements', foreignKey: 'communityId' }); Announcement.belongsTo(Community, { as: 'community', foreignKey: 'communityId' });
User.hasMany(Announcement, { as: 'publishedAnnouncements', foreignKey: 'authorId' }); Announcement.belongsTo(User, { as: 'author', foreignKey: 'authorId' });
User.hasMany(Notification, { as: 'notifications', foreignKey: 'userId' }); Notification.belongsTo(User, { as: 'user', foreignKey: 'userId' });
User.hasMany(AuditLog, { as: 'auditEntries', foreignKey: 'userId' }); AuditLog.belongsTo(User, { as: 'user', foreignKey: 'userId' });
User.hasMany(User, { as: 'approvedUsers', foreignKey: 'approvedById' });
User.belongsTo(User, { as: 'approvedBy', foreignKey: 'approvedById' });
User.hasMany(PasswordResetToken, { as: 'passwordResetTokens', foreignKey: 'userId' });
PasswordResetToken.belongsTo(User, { as: 'user', foreignKey: 'userId' });

Community.hasMany(CommunityFeedback, { as: 'feedback', foreignKey: 'communityId' }); CommunityFeedback.belongsTo(Community, { as: 'community', foreignKey: 'communityId' });
WaterPoint.hasMany(CommunityFeedback, { as: 'feedback', foreignKey: 'waterPointId' }); CommunityFeedback.belongsTo(WaterPoint, { as: 'waterPoint', foreignKey: 'waterPointId' });
User.hasMany(CommunityFeedback, { as: 'submittedFeedback', foreignKey: 'submittedById' }); CommunityFeedback.belongsTo(User, { as: 'submittedBy', foreignKey: 'submittedById' });
User.hasMany(CommunityFeedback, { as: 'resolvedFeedback', foreignKey: 'resolvedById' }); CommunityFeedback.belongsTo(User, { as: 'resolvedBy', foreignKey: 'resolvedById' });

Community.hasMany(Household, { as: 'households', foreignKey: 'communityId' }); Household.belongsTo(Community, { as: 'community', foreignKey: 'communityId' });
WaterPoint.hasMany(Household, { as: 'households', foreignKey: 'waterPointId' }); Household.belongsTo(WaterPoint, { as: 'waterPoint', foreignKey: 'waterPointId' });
User.hasMany(Household, { as: 'registeredHouseholds', foreignKey: 'registeredById' }); Household.belongsTo(User, { as: 'registeredBy', foreignKey: 'registeredById' });

User.hasMany(QualifiedReviewer, { as: 'reviewerRegistrations', foreignKey: 'userId' }); QualifiedReviewer.belongsTo(User, { as: 'reviewer', foreignKey: 'userId' });
User.hasMany(QualifiedReviewer, { as: 'approvedReviewers', foreignKey: 'approvedById' }); QualifiedReviewer.belongsTo(User, { as: 'approvedBy', foreignKey: 'approvedById' });

User.hasMany(Session, { as: 'sessions', foreignKey: 'userId' }); Session.belongsTo(User, { as: 'user', foreignKey: 'userId' });

WaterPoint.hasMany(Sensor, { as: 'sensors', foreignKey: 'waterPointId' }); Sensor.belongsTo(WaterPoint, { as: 'waterPoint', foreignKey: 'waterPointId' });
WaterPoint.hasMany(WaterLevelMeasurement, { as: 'sensorReadings', foreignKey: 'waterPointId' });
Sensor.hasMany(WaterLevelMeasurement, { as: 'readings', foreignKey: 'sensorId' }); WaterLevelMeasurement.belongsTo(Sensor, { as: 'sensor', foreignKey: 'sensorId' });
User.hasMany(WaterLevelMeasurement, { as: 'verifiedReadings', foreignKey: 'verifiedById' }); WaterLevelMeasurement.belongsTo(User, { as: 'verifiedBy', foreignKey: 'verifiedById' });

WaterPoint.hasMany(LabReport, { as: 'labReports', foreignKey: 'waterPointId' }); LabReport.belongsTo(WaterPoint, { as: 'waterPoint', foreignKey: 'waterPointId' });
Community.hasMany(LabReport, { as: 'labReports', foreignKey: 'communityId' }); LabReport.belongsTo(Community, { as: 'community', foreignKey: 'communityId' });
User.hasMany(LabReport, { as: 'verifiedLabReports', foreignKey: 'verifiedById' }); LabReport.belongsTo(User, { as: 'verifiedBy', foreignKey: 'verifiedById' });
User.hasMany(LabReport, { as: 'recordedLabReports', foreignKey: 'recordedById' }); LabReport.belongsTo(User, { as: 'recordedBy', foreignKey: 'recordedById' });

Community.hasMany(WaterTanker, { as: 'tankers', foreignKey: 'communityId' }); WaterTanker.belongsTo(Community, { as: 'community', foreignKey: 'communityId' });
WaterTanker.hasMany(TankerDelivery, { as: 'deliveries', foreignKey: 'tankerId' }); TankerDelivery.belongsTo(WaterTanker, { as: 'tanker', foreignKey: 'tankerId' });
User.hasMany(TankerDelivery, { as: 'drivenDeliveries', foreignKey: 'driverId' }); TankerDelivery.belongsTo(User, { as: 'driver', foreignKey: 'driverId' });
Community.hasMany(TankerDelivery, { as: 'tankerDeliveries', foreignKey: 'communityId' }); TankerDelivery.belongsTo(Community, { as: 'community', foreignKey: 'communityId' });

Community.hasMany(Supplier, { as: 'suppliers', foreignKey: 'communityId' }); Supplier.belongsTo(Community, { as: 'community', foreignKey: 'communityId' });
Community.hasMany(PurchaseOrder, { as: 'purchaseOrders', foreignKey: 'communityId' }); PurchaseOrder.belongsTo(Community, { as: 'community', foreignKey: 'communityId' });
User.hasMany(PurchaseOrder, { as: 'createdPurchaseOrders', foreignKey: 'createdById' }); PurchaseOrder.belongsTo(User, { as: 'createdBy', foreignKey: 'createdById' });

Household.hasMany(HouseholdAccessLog, { as: 'accessLogs', foreignKey: 'householdId' }); HouseholdAccessLog.belongsTo(Household, { as: 'household', foreignKey: 'householdId' });

module.exports = { sequelize, Community, User, WaterPoint, DistributionSchedule, DistributionRecord, WaterLevelMeasurement, WaterQualityInspection, WaterPointInspection, CommunityReport, ReportHistory, MaintenanceRequest, MaintenanceRecord, SparePart, SparePartUsage, Announcement, Notification, AuditLog, PasswordResetToken, CommunityFeedback, Household, HouseholdAccessLog, QualifiedReviewer, Session, AppSetting, Sensor, LabReport, WaterTanker, TankerDelivery, Supplier, PurchaseOrder };
