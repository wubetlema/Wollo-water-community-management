/**
 * OpenAPI 3.1 specification for the Wollo Water REST API.
 *
 * Served at GET /api/docs/openapi.json  (raw spec)
 * and  GET /api/docs                    (Swagger UI via unpkg CDN — dev only)
 *
 * Add a new path object for every new route. Keep descriptions short and
 * accurate; they are the first place a new developer looks when debugging a
 * 403 or unexpected 400.
 */

'use strict';

const spec = {
  openapi: '3.1.0',
  info: {
    title: 'Wollo Water API',
    version: '1.0.0',
    description: [
      'REST API for the Wollo Water community water management system.',
      '',
      '**Authentication**: every protected endpoint requires a valid session cookie (`wello_session`)',
      'issued by `POST /auth/login`, plus an `X-CSRF-Token` header matching the `wello_csrf` cookie',
      'for all mutating methods (POST, PATCH, PUT, DELETE).',
      '',
      '**Community isolation**: non-admin users can only read and write records belonging to',
      'their assigned community. Supplying a foreign `communityId` in a request body is silently',
      'overridden by the server.',
      '',
      '**Roles**: `ADMIN` | `COMMITTEE` | `TECHNICIAN` | `COMMUNITY`',
    ].join('\n'),
    contact: { name: 'Wollo Water project' },
    license: { name: 'Private — not for redistribution' },
  },
  servers: [
    { url: '/api', description: 'Same-origin API (development and production)' },
  ],
  components: {
    securitySchemes: {
      sessionCookie: {
        type: 'apiKey',
        in: 'cookie',
        name: 'wello_session',
        description: 'HttpOnly session cookie set by POST /auth/login',
      },
      csrfHeader: {
        type: 'apiKey',
        in: 'header',
        name: 'X-CSRF-Token',
        description: 'Double-submit CSRF token from the wello_csrf cookie; required for all mutating requests',
      },
    },
    schemas: {
      Error: {
        type: 'object',
        required: ['error'],
        properties: {
          error: { type: 'string', description: 'Human-readable error message' },
          fields: { type: 'array', items: { type: 'object' }, description: 'Validation errors (400 only)' },
        },
      },
      Pagination: {
        type: 'object',
        required: ['limit', 'offset', 'total'],
        properties: {
          limit: { type: 'integer', minimum: 1 },
          offset: { type: 'integer', minimum: 0 },
          total: { type: 'integer', minimum: 0 },
        },
      },
      Community: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          name: { type: 'string', maxLength: 120 },
          region: { type: 'string', maxLength: 120 },
          zone: { type: ['string', 'null'] },
          woreda: { type: ['string', 'null'] },
          kebele: { type: ['string', 'null'] },
          active: { type: 'boolean' },
          annualMaintenanceBudget: { type: ['number', 'null'] },
        },
      },
      WaterPoint: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          name: { type: 'string' },
          type: { type: 'string', enum: ['BOREHOLE', 'SPRING', 'HAND_PUMP', 'RESERVOIR', 'PUBLIC_TAP', 'OTHER'] },
          location: { type: 'string' },
          latitude: { type: ['number', 'null'] },
          longitude: { type: ['number', 'null'] },
          status: { type: 'string', enum: ['OPERATIONAL', 'MAINTENANCE', 'INACTIVE', 'PERMANENTLY_CLOSED'] },
          statusReason: { type: ['string', 'null'] },
          waterLevelPercent: { type: ['integer', 'null'] },
          lowWaterThresholdPercent: { type: 'integer', minimum: 0, maximum: 100 },
          waterSafetyStatus: { type: 'string', enum: ['UNKNOWN', 'DO_NOT_USE', 'RETEST_REQUIRED', 'VERIFIED_SAFE'] },
          communityId: { type: 'integer' },
        },
      },
      DistributionSchedule: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          waterPointId: { type: 'integer' },
          communityId: { type: 'integer' },
          groupName: { type: 'string' },
          startsAt: { type: 'string', format: 'date-time' },
          endsAt: { type: 'string', format: 'date-time' },
          status: { type: 'string', enum: ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] },
          householdCount: { type: ['integer', 'null'] },
        },
      },
      CommunityReport: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          title: { type: 'string' },
          description: { type: 'string' },
          type: { type: 'string', enum: ['SHORTAGE', 'SUPPLY_ISSUE', 'LEAK', 'DAMAGE', 'WATER_QUALITY_CONCERN', 'OTHER'] },
          status: { type: 'string', enum: ['OPEN', 'UNDER_REVIEW', 'ASSIGNED', 'RESOLVED'] },
          priority: { type: 'string', enum: ['LOW', 'NORMAL', 'HIGH', 'URGENT'] },
          communityId: { type: 'integer' },
        },
      },
      MaintenanceRequest: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          title: { type: 'string' },
          description: { type: 'string' },
          priority: { type: 'string', enum: ['LOW', 'NORMAL', 'HIGH', 'URGENT'] },
          status: { type: 'string', enum: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'REJECTED', 'CANCELLED'] },
          waterPointId: { type: 'integer' },
          communityId: { type: 'integer' },
          assignedToId: { type: ['integer', 'null'] },
        },
      },
      Notification: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          userId: { type: 'integer' },
          title: { type: 'string' },
          body: { type: 'string' },
          readAt: { type: ['string', 'null'], format: 'date-time' },
          link: { type: ['string', 'null'] },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      CommunityFeedback: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          title: { type: 'string' },
          description: { type: 'string' },
          type: { type: 'string', enum: ['SATISFACTION_SURVEY', 'COMPLAINT', 'SERVICE_RATING', 'PARTICIPATION', 'OTHER'] },
          rating: { type: ['integer', 'null'], minimum: 1, maximum: 5 },
          isAnonymous: { type: 'boolean' },
          status: { type: 'string', enum: ['OPEN', 'UNDER_REVIEW', 'RESOLVED', 'CLOSED'] },
          priority: { type: 'string', enum: ['LOW', 'NORMAL', 'HIGH', 'URGENT'] },
          communityId: { type: 'integer' },
          waterPointId: { type: ['integer', 'null'] },
          submittedById: { type: ['integer', 'null'] },
          submittedByName: { type: ['string', 'null'] },
          submittedByPhone: { type: ['string', 'null'] },
          resolvedAt: { type: ['string', 'null'], format: 'date-time' },
          resolvedById: { type: ['integer', 'null'] },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Household: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          headOfHouseholdName: { type: 'string' },
          phone: { type: ['string', 'null'] },
          membersCount: { type: 'integer' },
          communityId: { type: 'integer' },
          waterPointId: { type: ['integer', 'null'] },
          registeredById: { type: ['integer', 'null'] },
          active: { type: 'boolean' },
          notes: { type: ['string', 'null'] },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
    },
    responses: {
      Unauthorized: {
        description: 'Missing or invalid session',
        content: { 'application/json': { schema: { '$ref': '#/components/schemas/Error' } } },
      },
      Forbidden: {
        description: 'The caller does not have the required role or community scope',
        content: { 'application/json': { schema: { '$ref': '#/components/schemas/Error' } } },
      },
      NotFound: {
        description: 'The requested record does not exist or is out of community scope',
        content: { 'application/json': { schema: { '$ref': '#/components/schemas/Error' } } },
      },
      Conflict: {
        description: 'The request conflicts with an existing record',
        content: { 'application/json': { schema: { '$ref': '#/components/schemas/Error' } } },
      },
      ValidationError: {
        description: 'One or more request fields failed validation',
        content: { 'application/json': { schema: { '$ref': '#/components/schemas/Error' } } },
      },
    },
  },
  security: [{ sessionCookie: [], csrfHeader: [] }],
  paths: {
    '/health': {
      get: {
        summary: 'Liveness probe',
        description: 'Returns 200 if the process is running. No authentication required.',
        security: [],
        tags: ['Health'],
        responses: {
          200: { description: 'Service is running', content: { 'application/json': { schema: { type: 'object', properties: { status: { type: 'string' }, service: { type: 'string' } } } } } },
        },
      },
    },
    '/health/ready': {
      get: {
        summary: 'Readiness probe',
        description: 'Returns 200 if the database (and Redis in production) are reachable.',
        security: [],
        tags: ['Health'],
        responses: {
          200: { description: 'All dependencies available' },
          503: { description: 'One or more dependencies unavailable' },
        },
      },
    },
    '/auth/register': {
      post: {
        summary: 'Register a community account',
        description: 'Creates an inactive PENDING account and sends an email verification link. The account cannot log in until the email is verified AND an ADMIN or COMMITTEE member approves it. Rejected registrations may be resubmitted up to 3 times.',
        security: [],
        tags: ['Auth'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['fullName', 'email', 'password', 'communityId'],
                properties: {
                  fullName: { type: 'string', minLength: 2, maxLength: 120 },
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string', minLength: 12, maxLength: 128, description: 'Must contain uppercase, lowercase, digit, and symbol' },
                  communityId: { type: 'integer', minimum: 1 },
                  phone: { type: 'string', description: 'Optional phone number' },
                },
              },
            },
          },
        },
        responses: {
          202: { description: 'Registration accepted — verify email, then pending committee approval' },
          400: { '$ref': '#/components/responses/ValidationError' },
          409: { description: 'Email already registered or resubmission limit reached' },
        },
      },
    },
    '/auth/verify-email': {
      post: {
        summary: 'Verify email address',
        description: 'Consumes the one-time verification token emailed at registration. Required before committee approval.',
        security: [],
        tags: ['Auth'],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['token'], properties: { token: { type: 'string', minLength: 32, maxLength: 64 } } } } },
        },
        responses: { 200: { description: 'Email verified' }, 400: { description: 'Invalid or expired token' } },
      },
    },
    '/auth/registration/status': {
      post: {
        summary: 'Check registration approval status',
        description: 'Requires the applicant email and password. Reports approval status, email verification state, and any rejection reason.',
        security: [],
        tags: ['Auth'],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['email', 'password'], properties: { email: { type: 'string', format: 'email' }, password: { type: 'string' } } } } },
        },
        responses: { 200: { description: 'Status returned' }, 401: { description: 'Invalid credentials' } },
      },
    },
    '/auth/registration/resubmit': {
      post: {
        summary: 'Resubmit a rejected registration',
        description: 'Reopens a rejected registration as PENDING, issues a new email verification token, and notifies the committee. Limited to 3 resubmissions.',
        security: [],
        tags: ['Auth'],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['email'], properties: { email: { type: 'string', format: 'email' } } } } },
        },
        responses: { 200: { description: 'Resubmitted' }, 400: { description: 'Not a rejected registration' }, 409: { description: 'Resubmission limit reached' } },
      },
    },
    '/auth/registration/resend-verification': {
      post: {
        summary: 'Resend the email verification link',
        description: 'Sends a new verification email to a PENDING, UNVERIFIED account. Distinct from /registration/resubmit (which is only for REJECTED registrations). Rate-limited to 5 requests per 15 minutes per IP. Returns a generic message when the account does not match, to prevent address enumeration.',
        security: [],
        tags: ['Auth'],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['email'], properties: { email: { type: 'string', format: 'email' } } } } },
        },
        responses: {
          200: { description: 'Verification email sent (or generic response when account does not match)' },
          400: { '$ref': '#/components/responses/ValidationError' },
          429: { description: 'Rate limit exceeded (5 per 15 minutes per IP)' },
        },
      },
    },
    '/auth/sessions': {
      get: { summary: 'List the current account’s active sessions', tags: ['Auth'], responses: { 200: { description: 'Active sessions with current-session flag' } } },
    },
    '/auth/sessions/{id}': {
      delete: {
        summary: 'Revoke an individual session',
        tags: ['Auth'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { 200: { description: 'Session revoked' }, 400: { description: 'Cannot revoke current session' }, 404: { description: 'Session not found' } },
      },
    },
    '/auth/me/recovery-codes': {
      post: { summary: 'Generate new administrator recovery codes (ADMIN)', description: 'Invalidates previous codes and returns new single-use codes shown only once.', tags: ['Auth'], responses: { 200: { description: 'New recovery codes' } } },
    },
    '/auth/admin-recovery': {
      post: {
        summary: 'Recover an administrator account with a recovery code',
        description: 'Strong identity verification: requires a valid single-use recovery code plus a new password. Revokes all existing sessions.',
        security: [],
        tags: ['Auth'],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['email', 'recoveryCode', 'newPassword'], properties: { email: { type: 'string', format: 'email' }, recoveryCode: { type: 'string' }, newPassword: { type: 'string', minLength: 12 } } } } },
        },
        responses: { 200: { description: 'Account recovered' }, 401: { description: 'Invalid recovery code or recovery unavailable' } },
      },
    },
    '/auth/users/bulk-approval': {
      post: {
        summary: 'Bulk approve or reject pending registrations (ADMIN or COMMITTEE)',
        description: 'Committee members can only act within their community and cannot approve unverified emails. Administrator accounts are skipped.',
        tags: ['Auth'],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['ids', 'approvalStatus'], properties: { ids: { type: 'array', items: { type: 'integer' } }, approvalStatus: { type: 'string', enum: ['APPROVED', 'REJECTED'] }, rejectionReason: { type: 'string' } } } } },
        },
        responses: { 200: { description: 'Per-id results and summary' } },
      },
    },
    '/auth/admin/activity-summary': {
      get: { summary: 'Administrator activity summary (ADMIN)', tags: ['Auth'], responses: { 200: { description: 'Counts of users, lockouts, expiries, and recent audit activity' } } },
    },
    '/auth/admin/settings': {
      get: { summary: 'Get password policy and notification settings (ADMIN)', tags: ['Auth'], responses: { 200: { description: 'Settings' } } },
      put: { summary: 'Update password policy and notification settings (ADMIN)', tags: ['Auth'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { passwordPolicy: { type: 'object' }, notificationSettings: { type: 'object' } } } } } }, responses: { 200: { description: 'Updated' } } },
    },
    '/communities/{id}/suspend': {
      post: { summary: 'Suspend a community (ADMIN)', tags: ['Communities'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['reason'], properties: { reason: { type: 'string' } } } } } }, responses: { 200: { description: 'Suspended' }, 409: { description: 'Already suspended' } } },
    },
    '/communities/{id}/restore': {
      post: { summary: 'Restore a suspended community (ADMIN)', tags: ['Communities'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { reason: { type: 'string' } } } } } }, responses: { 200: { description: 'Restored' }, 409: { description: 'Already active' } } },
    },
    '/water-points/{id}/qr': {
      get: { summary: 'Get water-point QR identification (reference + deep link)', tags: ['Water Points'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'Reference number and QR content' }, 404: { description: 'Not found' } } },
    },
    '/sensors': {
      get: { summary: 'List IoT sensors', tags: ['Sensors'], responses: { 200: { description: 'Sensors' } } },
      post: { summary: 'Register a sensor on a water point (ADMIN/COMMITTEE)', tags: ['Sensors'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['name', 'waterPointId'], properties: { name: { type: 'string' }, waterPointId: { type: 'integer' }, sensorType: { type: 'string', enum: ['WATER_LEVEL', 'FLOW', 'QUALITY'] } } } } } }, responses: { 201: { description: 'Registered' } } },
    },
    '/sensors/{id}/readings': {
      post: { summary: 'Record a sensor reading (source=SENSOR)', description: 'Clearly marked as sensor-sourced; never presented as manual. Detects duplicates and suspicious sudden drops.', tags: ['Sensors'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['waterLevelPercent'], properties: { waterLevelPercent: { type: 'integer', minimum: 0, maximum: 100 } } } } } }, responses: { 201: { description: 'Recorded', source: 'SENSOR' }, 409: { description: 'Sensor not active' } } },
    },
    '/sensors/{id}/calibrate': {
      post: { summary: 'Calibrate a sensor (ADMIN/COMMITTEE)', tags: ['Sensors'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'Calibrated' } } },
    },
    '/sensors/verify-reading': {
      post: { summary: 'Supervisor verification of a measurement', tags: ['Sensors'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['measurementId'], properties: { measurementId: { type: 'integer' } } } } } }, responses: { 200: { description: 'Verified' } } },
    },
    '/sensors/trends': {
      get: { summary: 'Seasonal water-level trend comparison', tags: ['Sensors'], responses: { 200: { description: 'Seasonal averages' } } },
    },
    '/sensors/drop-alerts': {
      get: { summary: 'Repeated sudden-drop alerts', tags: ['Sensors'], responses: { 200: { description: 'Alert list' } } },
    },
    '/lab-reports': {
      get: { summary: 'List laboratory reports', tags: ['Lab Reports'], responses: { 200: { description: 'Reports' } } },
      post: { summary: 'Record a laboratory result (qualified personnel)', description: 'Records results supplied by qualified personnel. Does NOT independently certify water safety; independent review is still required.', tags: ['Lab Reports'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['waterPointId', 'sampleId', 'labName', 'collectedAt', 'parameters', 'results', 'assessment', 'assessorQualification'], properties: { sampleId: { type: 'string' }, labName: { type: 'string' }, labAccreditation: { type: 'string' }, collectedAt: { type: 'string', format: 'date-time' }, equipment: { type: 'string' }, method: { type: 'string' }, parameters: { type: 'object' }, results: { type: 'object' }, assessment: { type: 'string', enum: ['SAFE', 'UNSAFE', 'INCONCLUSIVE'] } } } } } }, responses: { 201: { description: 'Recorded (not a safety certification)' }, 409: { description: 'Duplicate sample ID' } } },
    },
    '/lab-reports/{id}/review': {
      post: { summary: 'Review a lab report (independent qualified reviewer)', tags: ['Lab Reports'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'Reviewed' } } },
    },
    '/lab-reports/follow-ups': {
      get: { summary: 'Follow-up testing reminders', tags: ['Lab Reports'], responses: { 200: { description: 'Due follow-ups' } } },
    },
    '/lab-reports/{id}/escalate': {
      post: { summary: 'Escalate to public-health authorities (ADMIN)', tags: ['Lab Reports'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'Escalated' } } },
    },
    '/tankers': {
      get: { summary: 'List water tankers', tags: ['Tankers'], responses: { 200: { description: 'Tankers' } } },
      post: { summary: 'Register a water tanker (ADMIN/COMMITTEE)', tags: ['Tankers'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['registrationNumber', 'capacityLitres'], properties: { registrationNumber: { type: 'string' }, capacityLitres: { type: 'number' }, driverName: { type: 'string' } } } } } }, responses: { 201: { description: 'Registered' }, 409: { description: 'Duplicate registration' } } },
    },
    '/tankers/{id}/deliveries': {
      get: { summary: 'List a tanker’s deliveries', tags: ['Tankers'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'Deliveries' } } },
      post: { summary: 'Record a delivery (route, volume, beneficiary, signature, losses)', tags: ['Tankers'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['deliveredLitres'], properties: { routeName: { type: 'string' }, deliveredLitres: { type: 'number' }, beneficiaryConfirmed: { type: 'boolean' }, signature: { type: 'string' } } } } } }, responses: { 201: { description: 'Recorded' } } },
    },
    '/tankers/plan/summary': {
      get: { summary: 'Daily / weekly distribution plan summary', tags: ['Tankers'], responses: { 200: { description: 'Plan summary with losses' } } },
    },
    '/auth/login': {
      post: {
        summary: 'Sign in',
        description: 'Validates credentials and sets an HttpOnly session cookie. Rate-limited to 10 attempts per IP per 15 minutes; 5 consecutive wrong passwords lock the account for 15 minutes.',
        security: [],
        tags: ['Auth'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Signed in — session cookie set', content: { 'application/json': { schema: { type: 'object', properties: { user: { type: 'object' } } } } } },
          401: { description: 'Invalid credentials or account unavailable' },
          429: { description: 'Rate limit exceeded' },
        },
      },
    },
    '/auth/logout': {
      post: {
        summary: 'Sign out',
        description: 'Clears the session cookie and increments tokenVersion to invalidate all existing JWTs for this account.',
        tags: ['Auth'],
        responses: {
          200: { description: 'Signed out' },
          401: { '$ref': '#/components/responses/Unauthorized' },
        },
      },
    },
    '/auth/me': {
      get: {
        summary: 'Get current user profile',
        tags: ['Auth'],
        responses: {
          200: { description: 'Current user object' },
          401: { '$ref': '#/components/responses/Unauthorized' },
        },
      },
      patch: {
        summary: 'Update profile',
        description: 'Updates fullName and/or phone for the current user.',
        tags: ['Auth'],
        requestBody: {
          content: { 'application/json': { schema: { type: 'object', properties: { fullName: { type: 'string' }, phone: { type: 'string' } } } } },
        },
        responses: {
          200: { description: 'Profile updated' },
          401: { '$ref': '#/components/responses/Unauthorized' },
        },
      },
    },
    '/communities': {
      get: {
        summary: 'List communities',
        description: 'Non-admin users receive only their assigned community. Admins receive all communities, paginated.',
        tags: ['Communities'],
        parameters: [
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200, default: 100 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0, default: 0 } },
          { name: 'active', in: 'query', schema: { type: 'boolean' } },
        ],
        responses: {
          200: {
            description: 'List of communities',
            content: {
              'application/json': {
                schema: {
                  type: 'object', properties: {
                    communities: { type: 'array', items: { '$ref': '#/components/schemas/Community' } },
                    pagination: { '$ref': '#/components/schemas/Pagination' },
                  }
                }
              }
            },
          },
          401: { '$ref': '#/components/responses/Unauthorized' },
        },
      },
      post: {
        summary: 'Create a community (ADMIN only)',
        tags: ['Communities'],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['name', 'region'], properties: { name: { type: 'string' }, region: { type: 'string' } } } } },
        },
        responses: {
          201: { description: 'Community created' },
          400: { '$ref': '#/components/responses/ValidationError' },
          403: { '$ref': '#/components/responses/Forbidden' },
        },
      },
    },
    '/water-points': {
      get: {
        summary: 'List water points',
        description: 'Community-scoped. Admins see all; other roles see only their community.',
        tags: ['Water Points'],
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['OPERATIONAL', 'MAINTENANCE', 'INACTIVE', 'PERMANENTLY_CLOSED'] } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200, default: 100 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0, default: 0 } },
        ],
        responses: {
          200: { description: 'Paginated water point list', content: { 'application/json': { schema: { type: 'object', properties: { waterPoints: { type: 'array', items: { '$ref': '#/components/schemas/WaterPoint' } }, pagination: { '$ref': '#/components/schemas/Pagination' } } } } } },
          401: { '$ref': '#/components/responses/Unauthorized' },
        },
      },
      post: {
        summary: 'Create a water point (ADMIN or COMMITTEE)',
        description: 'Creates a water point. Non-admin users can only create points in their own community.',
        tags: ['Water Points'],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['name', 'type', 'location'], properties: { name: { type: 'string', minLength: 2, maxLength: 160 }, type: { type: 'string', enum: ['BOREHOLE', 'SPRING', 'HAND_PUMP', 'RESERVOIR', 'PUBLIC_TAP', 'OTHER'] }, location: { type: 'string', minLength: 1, maxLength: 255 }, communityId: { type: 'integer', description: 'Required for ADMIN; overridden for other roles' }, status: { type: 'string', enum: ['OPERATIONAL', 'MAINTENANCE', 'INACTIVE', 'PERMANENTLY_CLOSED'], default: 'OPERATIONAL' }, statusReason: { type: 'string', maxLength: 1000 }, notes: { type: 'string', maxLength: 5000 }, manufacturer: { type: 'string', maxLength: 120 }, modelName: { type: 'string', maxLength: 120 }, serialNumber: { type: 'string', maxLength: 120 }, installationDate: { type: 'string', format: 'date-time' }, warrantyExpiresAt: { type: 'string', format: 'date-time' }, maintenanceIntervalDays: { type: 'integer', minimum: 1, maximum: 3650 }, nextMaintenanceAt: { type: 'string', format: 'date-time' }, lowWaterThresholdPercent: { type: 'integer', minimum: 0, maximum: 100 }, householdCapacity: { type: 'integer', minimum: 1 }, latitude: { type: 'number', minimum: -90, maximum: 90 }, longitude: { type: 'number', minimum: -180, maximum: 180 } } } } },
        },
        responses: { 201: { description: 'Created', content: { 'application/json': { schema: { type: 'object', properties: { waterPoint: { '$ref': '#/components/schemas/WaterPoint' } } } } } }, 400: { '$ref': '#/components/responses/ValidationError' }, 403: { '$ref': '#/components/responses/Forbidden' } },
      },
    },
    '/water-points/{id}': {
      patch: {
        summary: 'Update a water point (ADMIN or COMMITTEE)',
        description: 'Status changes require a reason. Restoring to OPERATIONAL requires `restorationConfirmed: true` and no unresolved maintenance.',
        tags: ['Water Points'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: {
          content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string', minLength: 2, maxLength: 160 }, type: { type: 'string', enum: ['BOREHOLE', 'SPRING', 'HAND_PUMP', 'RESERVOIR', 'PUBLIC_TAP', 'OTHER'] }, location: { type: 'string', minLength: 1, maxLength: 255 }, latitude: { type: 'number', minimum: -90, maximum: 90 }, longitude: { type: 'number', minimum: -180, maximum: 180 }, manufacturer: { type: 'string', maxLength: 120 }, modelName: { type: 'string', maxLength: 120 }, serialNumber: { type: 'string', maxLength: 120 }, installationDate: { type: 'string', format: 'date-time' }, warrantyExpiresAt: { type: 'string', format: 'date-time' }, maintenanceIntervalDays: { type: 'integer', minimum: 1, maximum: 3650 }, nextMaintenanceAt: { type: 'string', format: 'date-time' }, status: { type: 'string', enum: ['OPERATIONAL', 'MAINTENANCE', 'INACTIVE', 'PERMANENTLY_CLOSED'] }, statusReason: { type: 'string', maxLength: 1000 }, restorationConfirmed: { type: 'boolean' }, notes: { type: 'string', maxLength: 5000 }, lowWaterThresholdPercent: { type: 'integer', minimum: 0, maximum: 100 }, householdCapacity: { type: 'integer', minimum: 1 } } } } },
        },
        responses: { 200: { description: 'Updated' }, 400: { '$ref': '#/components/responses/ValidationError' }, 403: { '$ref': '#/components/responses/Forbidden' }, 404: { '$ref': '#/components/responses/NotFound' }, 409: { '$ref': '#/components/responses/Conflict' } },
      },
      delete: {
        summary: 'Hard delete — always returns 409',
        description: 'Hard deletion is intentionally disabled. Set `status: PERMANENTLY_CLOSED` with a reason instead.',
        tags: ['Water Points'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 409: { description: 'Hard deletion disabled — use PERMANENTLY_CLOSED' } },
      },
    },
    '/schedules': {
      get: {
        summary: 'List distribution schedules (community-scoped)',
        tags: ['Schedules'],
        parameters: [
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 100 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: { 200: { description: 'Paginated schedule list' }, 401: { '$ref': '#/components/responses/Unauthorized' } },
      },
      post: {
        summary: 'Create a distribution schedule (ADMIN or COMMITTEE)',
        description: 'Validates that the water point is OPERATIONAL and that no other schedule overlaps. The overlap check is serialized with a row lock.',
        tags: ['Schedules'],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['waterPointId', 'startsAt', 'endsAt', 'groupName'], properties: { waterPointId: { type: 'integer', minimum: 1 }, startsAt: { type: 'string', format: 'date-time' }, endsAt: { type: 'string', format: 'date-time' }, groupName: { type: 'string', minLength: 1, maxLength: 160 }, householdCount: { type: 'integer', minimum: 1 } } } } },
        },
        responses: { 201: { description: 'Created', content: { 'application/json': { schema: { type: 'object', properties: { schedule: { '$ref': '#/components/schemas/DistributionSchedule' } } } } } }, 400: { '$ref': '#/components/responses/ValidationError' }, 409: { '$ref': '#/components/responses/Conflict' } },
      },
    },
    '/schedules/{id}': {
      patch: {
        summary: 'Update a distribution schedule (ADMIN or COMMITTEE)',
        description: 'Only SCHEDULED distributions may be edited. Cancelling requires a reason.',
        tags: ['Schedules'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', properties: { waterPointId: { type: 'integer', minimum: 1 }, startsAt: { type: 'string', format: 'date-time' }, endsAt: { type: 'string', format: 'date-time' }, groupName: { type: 'string', minLength: 1, maxLength: 160 }, householdCount: { type: 'integer', minimum: 1 }, status: { type: 'string', enum: ['CANCELLED'] }, cancellationReason: { type: 'string', maxLength: 1000 } } } } },
        },
        responses: { 200: { description: 'Updated' }, 400: { '$ref': '#/components/responses/ValidationError' }, 403: { '$ref': '#/components/responses/Forbidden' }, 404: { '$ref': '#/components/responses/NotFound' }, 409: { '$ref': '#/components/responses/Conflict' } },
      },
    },
    '/schedules/{id}/start': {
      post: {
        summary: 'Start a scheduled distribution (ADMIN or COMMITTEE)',
        description: 'Empty request body. Transitions a SCHEDULED distribution to IN_PROGRESS.',
        tags: ['Schedules'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' } } } },
        responses: { 200: { description: 'Distribution started' }, 409: { description: 'Schedule is not in SCHEDULED status or water point is not OPERATIONAL' } },
      },
    },
    '/schedules/{id}/records': {
      post: {
        summary: 'Record a distribution delivery (ADMIN or COMMITTEE)',
        tags: ['Schedules'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['distributedLitres', 'householdCount'], properties: { distributedLitres: { type: 'number', minimum: 0.01 }, householdCount: { type: 'integer', minimum: 1 }, idempotencyKey: { type: 'string', minLength: 8, maxLength: 100 }, notes: { type: 'string', maxLength: 5000 } } } } },
        },
        responses: { 201: { description: 'Record created' }, 200: { description: 'Idempotent replay' }, 409: { description: 'Schedule is not IN_PROGRESS' } },
      },
    },
    '/schedules/{id}/complete': {
      post: {
        summary: 'Complete a distribution (ADMIN or COMMITTEE)',
        description: 'Empty request body. Requires at least one delivery record.',
        tags: ['Schedules'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' } } } },
        responses: { 200: { description: 'Completed' }, 400: { description: 'No delivery records exist' }, 409: { description: 'Not IN_PROGRESS' } },
      },
    },
    '/reports': {
      get: {
        summary: 'List community reports (community-scoped)',
        tags: ['Reports'],
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['OPEN', 'UNDER_REVIEW', 'ASSIGNED', 'RESOLVED'] } },
          { name: 'type', in: 'query', schema: { type: 'string' } },
          { name: 'priority', in: 'query', schema: { type: 'string' } },
          { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 100 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: { 200: { description: 'Paginated report list' }, 401: { '$ref': '#/components/responses/Unauthorized' } },
      },
      post: {
        summary: 'Submit a community report (any authenticated role)',
        description: 'Duplicate detection uses a SHA-256 key on (community, type, waterPoint, title, date). A matching key within the same day returns 409.',
        tags: ['Reports'],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['title', 'description', 'type'], properties: { title: { type: 'string', minLength: 1, maxLength: 180 }, description: { type: 'string', minLength: 1, maxLength: 10000 }, type: { type: 'string', enum: ['SHORTAGE', 'SUPPLY_ISSUE', 'LEAK', 'DAMAGE', 'WATER_QUALITY_CONCERN', 'OTHER'] }, priority: { type: 'string', enum: ['LOW', 'NORMAL', 'HIGH', 'URGENT'], default: 'NORMAL' }, waterPointId: { type: 'integer', minimum: 1, description: 'Must belong to the same community' }, communityId: { type: 'integer', minimum: 1, description: 'Required for ADMIN; overridden for other roles' }, reporterName: { type: 'string', maxLength: 120 }, reporterPhone: { type: 'string', pattern: '^\\+?[0-9\\s()-]{7,30}$' }, latitude: { type: 'number', minimum: -90, maximum: 90 }, longitude: { type: 'number', minimum: -180, maximum: 180 }, attachments: { type: 'array', maxItems: 10, items: { type: 'object', properties: { url: { type: 'string', format: 'uri' }, name: { type: 'string', maxLength: 255 } } } } } } } },
        },
        responses: { 201: { description: 'Report submitted', content: { 'application/json': { schema: { type: 'object', properties: { report: { '$ref': '#/components/schemas/CommunityReport' } } } } } }, 409: { description: 'Duplicate report detected' } },
      },
    },
    '/maintenance': {
      get: {
        summary: 'List maintenance requests (community-scoped)',
        description: 'TECHNICIAN role sees only requests assigned to them.',
        tags: ['Maintenance'],
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'REJECTED', 'CANCELLED'] } },
          { name: 'overdue', in: 'query', schema: { type: 'boolean' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 100 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: { 200: { description: 'Paginated request list' }, 401: { '$ref': '#/components/responses/Unauthorized' } },
      },
      post: {
        summary: 'Submit a maintenance request (any authenticated role)',
        description: 'Water point must belong to the user’s community. SLA is set by priority.',
        tags: ['Maintenance'],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['title', 'description', 'waterPointId'], properties: { title: { type: 'string', minLength: 1, maxLength: 180 }, description: { type: 'string', minLength: 1, maxLength: 10000 }, waterPointId: { type: 'integer', minimum: 1 }, priority: { type: 'string', enum: ['LOW', 'NORMAL', 'HIGH', 'URGENT'], default: 'NORMAL' } } } } },
        },
        responses: { 201: { description: 'Request created', content: { 'application/json': { schema: { type: 'object', properties: { request: { '$ref': '#/components/schemas/MaintenanceRequest' } } } } } }, 400: { '$ref': '#/components/responses/ValidationError' } },
      },
    },
    '/maintenance/{id}': {
      patch: {
        summary: 'Update a maintenance request (ADMIN, COMMITTEE, or TECHNICIAN)',
        description: 'TECHNICIAN can only update requests assigned to them. Status transitions are restricted.',
        tags: ['Maintenance'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', properties: { status: { type: 'string', enum: ['ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'REJECTED', 'CANCELLED'] }, assignedToId: { type: 'integer', minimum: 1 }, resolutionNotes: { type: 'string', maxLength: 5000 }, reason: { type: 'string', maxLength: 1000 } } } } },
        },
        responses: { 200: { description: 'Updated' }, 400: { '$ref': '#/components/responses/ValidationError' }, 403: { '$ref': '#/components/responses/Forbidden' }, 404: { '$ref': '#/components/responses/NotFound' }, 409: { '$ref': '#/components/responses/Conflict' } },
      },
    },
    '/maintenance/{id}/records': {
      post: {
        summary: 'Record maintenance work (ADMIN, COMMITTEE, or TECHNICIAN)',
        description: 'Can only be added while the request is IN_PROGRESS. Completion requires notes and optionally marks the request RESOLVED.',
        tags: ['Maintenance'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['workDescription'], properties: { workDescription: { type: 'string', minLength: 1, maxLength: 10000 }, partsUsed: { type: 'string', maxLength: 5000 }, cost: { type: 'number', minimum: 0 }, partsCost: { type: 'number', minimum: 0 }, laborCost: { type: 'number', minimum: 0 }, beforeStatus: { type: 'string', enum: ['OPERATIONAL', 'MAINTENANCE', 'INACTIVE', 'PERMANENTLY_CLOSED'] }, afterStatus: { type: 'string', enum: ['OPERATIONAL', 'MAINTENANCE', 'INACTIVE', 'PERMANENTLY_CLOSED'] }, notes: { type: 'string', maxLength: 5000 }, completedAt: { type: 'string', format: 'date-time' }, complete: { type: 'boolean' }, inventoryUses: { type: 'array', maxItems: 20, items: { type: 'object', required: ['sparePartId', 'quantity'], properties: { sparePartId: { type: 'integer', minimum: 1 }, quantity: { type: 'number', minimum: 0.01, maximum: 999999 } } } } } } } },
        },
        responses: { 201: { description: 'Record created' }, 400: { '$ref': '#/components/responses/ValidationError' }, 403: { '$ref': '#/components/responses/Forbidden' }, 404: { '$ref': '#/components/responses/NotFound' }, 409: { '$ref': '#/components/responses/Conflict' } },
      },
    },
    '/notifications': {
      get: {
        summary: 'List notifications for the current user',
        tags: ['Notifications'],
        parameters: [
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0, default: 0 } },
          { name: 'unread', in: 'query', schema: { type: 'boolean' }, description: 'Filter to unread only' },
        ],
        responses: {
          200: { description: 'Paginated notification list', content: { 'application/json': { schema: { type: 'object', properties: { notifications: { type: 'array', items: { '$ref': '#/components/schemas/Notification' } }, pagination: { '$ref': '#/components/schemas/Pagination' } } } } } },
          401: { '$ref': '#/components/responses/Unauthorized' },
        },
      },
    },
    '/notifications/{id}/read': {
      patch: {
        summary: 'Mark a notification as read',
        tags: ['Notifications'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: 'Marked read' }, 404: { '$ref': '#/components/responses/NotFound' } },
      },
    },
    '/notifications/read-all': {
      patch: {
        summary: 'Mark all notifications as read',
        tags: ['Notifications'],
        responses: { 200: { description: 'All marked read' }, 401: { '$ref': '#/components/responses/Unauthorized' } },
      },
    },
    '/audit-logs': {
      get: {
        summary: 'Search audit logs (ADMIN only)',
        tags: ['Audit'],
        parameters: [
          { name: 'action', in: 'query', schema: { type: 'string' } },
          { name: 'entityType', in: 'query', schema: { type: 'string' } },
          { name: 'userId', in: 'query', schema: { type: 'integer' } },
          { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 100 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: { 200: { description: 'Paginated audit log' }, 403: { '$ref': '#/components/responses/Forbidden' } },
      },
    },
    '/dashboard': {
      get: { summary: 'Dashboard summary metrics (community-scoped)', tags: ['Dashboard'], responses: { 200: { description: 'Summary object' } } },
    },
    '/dashboard/analytics': {
      get: {
        summary: 'Date-range analytics (community-scoped)',
        tags: ['Dashboard'],
        parameters: [
          { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'communityId', in: 'query', schema: { type: 'integer' }, description: 'ADMIN only' },
        ],
        responses: { 200: { description: 'Analytics object' } },
      },
    },
    '/dashboard/forecast': {
      get: { summary: 'Water-level trend outlook (community-scoped)', tags: ['Dashboard'], responses: { 200: { description: 'Forecast array' } } },
    },
    '/pdf-reports/monthly': {
      get: {
        summary: 'Download monthly PDF report (ADMIN or COMMITTEE)',
        description: 'Generates a comprehensive PDF report for the specified month covering water availability, maintenance, water quality, household coverage, and spare parts. Defaults to current month. ADMIN must provide communityId query parameter.',
        tags: ['Reports'],
        parameters: [
          { name: 'month', in: 'query', schema: { type: 'string', format: 'date' }, description: 'Any date within the target month (YYYY-MM-DD). Defaults to today.' },
          { name: 'communityId', in: 'query', schema: { type: 'integer' }, description: 'Required for ADMIN; ignored for other roles' },
        ],
        responses: {
          200: { description: 'PDF file', content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } } },
          401: { '$ref': '#/components/responses/Unauthorized' },
          403: { '$ref': '#/components/responses/Forbidden' },
        },
      },
    },
    '/pdf-reports/annual': {
      get: {
        summary: 'Download annual PDF report (ADMIN or COMMITTEE)',
        description: 'Generates a comprehensive PDF report for the specified year covering water availability, maintenance, water quality, household coverage, and spare parts. Defaults to current year. ADMIN must provide communityId query parameter.',
        tags: ['Reports'],
        parameters: [
          { name: 'year', in: 'query', schema: { type: 'integer', minimum: 2020, maximum: 2030 }, description: 'Target year. Defaults to current year.' },
          { name: 'communityId', in: 'query', schema: { type: 'integer' }, description: 'Required for ADMIN; ignored for other roles' },
        ],
        responses: {
          200: { description: 'PDF file', content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } } },
          401: { '$ref': '#/components/responses/Unauthorized' },
          403: { '$ref': '#/components/responses/Forbidden' },
        },
      },
    },
    '/water-quality': {
      get: { summary: 'List water quality tests (community-scoped)', tags: ['Water Quality'], responses: { 200: { description: 'Paginated list' } } },
      post: {
        summary: 'Record a water quality test (ADMIN or COMMITTEE)',
        tags: ['Water Quality'],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['waterPointId', 'testDate', 'performedBy', 'assessorQualification', 'parameters', 'results', 'assessment'], properties: { waterPointId: { type: 'integer', minimum: 1 }, testDate: { type: 'string', format: 'date-time' }, performedBy: { type: 'string', minLength: 2, maxLength: 160 }, assessorQualification: { type: 'string', minLength: 3, maxLength: 200 }, parameters: { type: 'object', description: 'Non-empty object of up to 40 scalar result values' }, results: { type: 'object', description: 'Non-empty object of up to 40 scalar result values' }, assessment: { type: 'string', enum: ['SAFE', 'UNSAFE', 'INCONCLUSIVE'] }, notes: { type: 'string', maxLength: 5000 } } } } },
        },
        responses: { 201: { description: 'Test recorded' }, 400: { '$ref': '#/components/responses/ValidationError' }, 403: { '$ref': '#/components/responses/Forbidden' }, 404: { description: 'Water point not found' } },
      },
    },
    '/water-quality/{id}/review': {
      post: {
        summary: 'Review a pending water quality test (ADMIN or COMMITTEE)',
        description: 'Reviewer must be an active, administrator-registered qualified reviewer and different from the person who recorded the test. Clearing a DO NOT USE restriction requires public-health authority.',
        tags: ['Water Quality'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['decision', 'reviewerQualification', 'verificationNotes'], properties: { decision: { type: 'string', enum: ['VERIFY', 'REJECT'] }, reviewerQualification: { type: 'string', minLength: 3, maxLength: 200 }, verificationNotes: { type: 'string', minLength: 10, maxLength: 5000 } } } } },
        },
        responses: { 200: { description: 'Reviewed' }, 400: { description: 'Self-review not allowed' }, 403: { description: 'Not a registered reviewer, or public-health authority required to clear a restriction' }, 404: { description: 'Test not found' }, 409: { description: 'Already reviewed' } },
      },
    },
    '/water-quality/reviewers': {
      get: { summary: 'List qualified reviewer registrations (ADMIN sees all; COMMITTEE sees active)', tags: ['Water Quality'], responses: { 200: { description: 'List of reviewers' } } },
      post: {
        summary: 'Register a qualified reviewer (ADMIN)',
        tags: ['Water Quality'],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['userId', 'qualificationType', 'qualificationReference'], properties: { userId: { type: 'integer', minimum: 1 }, qualificationType: { type: 'string', enum: ['PUBLIC_HEALTH_OFFICER', 'ENVIRONMENTAL_HEALTH_SPECIALIST', 'WATER_QUALITY_ANALYST', 'LAB_TECHNICIAN', 'OTHER'] }, qualificationReference: { type: 'string', minLength: 3, maxLength: 120 }, publicHealthAuthority: { type: 'boolean' }, notes: { type: 'string', maxLength: 2000 } } } } },
        },
        responses: { 201: { description: 'Reviewer registered' }, 400: { '$ref': '#/components/responses/ValidationError' }, 403: { '$ref': '#/components/responses/Forbidden' }, 409: { description: 'User already registered' } },
      },
    },
    '/water-quality/reviewers/{id}': {
      patch: {
        summary: 'Update a qualified reviewer registration (ADMIN)',
        tags: ['Water Quality'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', properties: { qualificationType: { type: 'string', enum: ['PUBLIC_HEALTH_OFFICER', 'ENVIRONMENTAL_HEALTH_SPECIALIST', 'WATER_QUALITY_ANALYST', 'LAB_TECHNICIAN', 'OTHER'] }, qualificationReference: { type: 'string', minLength: 3, maxLength: 120 }, publicHealthAuthority: { type: 'boolean' }, active: { type: 'boolean' }, notes: { type: 'string', maxLength: 2000 } } } } },
        },
        responses: { 200: { description: 'Updated' }, 400: { '$ref': '#/components/responses/ValidationError' }, 403: { '$ref': '#/components/responses/Forbidden' }, 404: { description: 'Reviewer not found' } },
      },
    },
    '/inspections': {
      get: { summary: 'List water point inspections (community-scoped)', tags: ['Inspections'], responses: { 200: { description: 'Paginated list' } } },
      post: {
        summary: 'Record a preventive inspection (ADMIN or COMMITTEE)',
        tags: ['Inspections'],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['waterPointId', 'overallCondition', 'functionality', 'cleanliness', 'accessibility', 'sanitation'], properties: { waterPointId: { type: 'integer', minimum: 1 }, inspectedAt: { type: 'string', format: 'date-time' }, clientOperationId: { type: 'string', format: 'uuid' }, overallCondition: { type: 'string', enum: ['GOOD', 'FAIR', 'POOR'] }, functionality: { type: 'string', enum: ['OPERATIONAL', 'LIMITED', 'NON_FUNCTIONAL'] }, cleanliness: { type: 'string', enum: ['GOOD', 'FAIR', 'POOR'] }, accessibility: { type: 'string', enum: ['GOOD', 'FAIR', 'POOR'] }, sanitation: { type: 'string', enum: ['GOOD', 'FAIR', 'POOR'] }, followUpDueAt: { type: 'string', format: 'date-time' }, notes: { type: 'string', maxLength: 5000 } } } } },
        },
        responses: { 201: { description: 'Recorded' }, 200: { description: 'Idempotent replay' }, 400: { '$ref': '#/components/responses/ValidationError' }, 403: { '$ref': '#/components/responses/Forbidden' }, 404: { description: 'Water point not found' } },
      },
    },
    '/announcements': {
      get: { summary: 'List published announcements (community-scoped)', tags: ['Announcements'], responses: { 200: { description: 'List' } } },
      post: {
        summary: 'Publish an announcement (ADMIN or COMMITTEE)',
        tags: ['Announcements'],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['title', 'body'], properties: { title: { type: 'string', minLength: 1, maxLength: 180 }, body: { type: 'string', minLength: 1, maxLength: 10000 }, category: { type: 'string', enum: ['SERVICE_UPDATE', 'COMMUNITY_UPDATE', 'REMINDER'], default: 'COMMUNITY_UPDATE' }, communityId: { type: 'integer', minimum: 1, description: 'Required for ADMIN; overridden for other roles' } } } } },
        },
        responses: { 201: { description: 'Published', content: { 'application/json': { schema: { type: 'object', properties: { announcement: { type: 'object' } } } } } }, 400: { '$ref': '#/components/responses/ValidationError' }, 403: { '$ref': '#/components/responses/Forbidden' } },
      },
    },
    '/announcements/{id}': {
      patch: {
        summary: 'Update an announcement (ADMIN or COMMITTEE)',
        tags: ['Announcements'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', properties: { title: { type: 'string', minLength: 1, maxLength: 180 }, body: { type: 'string', minLength: 1, maxLength: 10000 }, category: { type: 'string', enum: ['SERVICE_UPDATE', 'COMMUNITY_UPDATE', 'REMINDER'] }, publishedAt: { type: 'string', format: 'date-time' }, expiresAt: { type: ['string', 'null'], format: 'date-time' } } } } },
        },
        responses: { 200: { description: 'Updated' }, 400: { '$ref': '#/components/responses/ValidationError' }, 403: { '$ref': '#/components/responses/Forbidden' }, 404: { description: 'Announcement not found' } },
      },
    },
    '/integrations/sms/inbound': {
      post: {
        summary: 'Receive an inbound SMS report from the gateway',
        description: 'Requires a bearer token matching SMS_WEBHOOK_TOKEN. Rate-limited to 120 requests per hour per IP.',
        security: [{ csrfHeader: [] }],
        tags: ['Integrations'],
        responses: { 201: { description: 'Report created' }, 200: { description: 'Duplicate' }, 401: { description: 'Invalid gateway token' } },
      },
    },
    '/integrations/ussd': {
      post: {
        summary: 'Receive a USSD session step from the gateway',
        security: [{ csrfHeader: [] }],
        tags: ['Integrations'],
        responses: { 200: { description: 'USSD text response (text/plain)' } },
      },
    },
    '/feedback': {
      get: {
        summary: 'List community feedback (community-scoped)',
        tags: ['Feedback'],
        parameters: [
          { name: 'type', in: 'query', schema: { type: 'string', enum: ['SATISFACTION_SURVEY', 'COMPLAINT', 'SERVICE_RATING', 'PARTICIPATION', 'OTHER'] } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['OPEN', 'UNDER_REVIEW', 'RESOLVED', 'CLOSED'] } },
          { name: 'priority', in: 'query', schema: { type: 'string', enum: ['LOW', 'NORMAL', 'HIGH', 'URGENT'] } },
          { name: 'isAnonymous', in: 'query', schema: { type: 'boolean' } },
          { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 100 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: { 200: { description: 'Paginated feedback list' }, 401: { '$ref': '#/components/responses/Unauthorized' } },
      },
      post: {
        summary: 'Submit community feedback (any authenticated role)',
        tags: ['Feedback'],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['title', 'description'], properties: { title: { type: 'string', minLength: 1, maxLength: 180 }, description: { type: 'string', minLength: 1, maxLength: 10000 }, type: { type: 'string', enum: ['SATISFACTION_SURVEY', 'COMPLAINT', 'SERVICE_RATING', 'PARTICIPATION', 'OTHER'], default: 'SATISFACTION_SURVEY' }, rating: { type: 'integer', minimum: 1, maximum: 5 }, isAnonymous: { type: 'boolean', default: false }, priority: { type: 'string', enum: ['LOW', 'NORMAL', 'HIGH', 'URGENT'], default: 'NORMAL' }, communityId: { type: 'integer', description: 'Required for ADMIN; overridden for other roles' }, waterPointId: { type: 'integer', minimum: 1 }, submittedByName: { type: 'string', maxLength: 120 }, submittedByPhone: { type: 'string' }, latitude: { type: 'number', minimum: -90, maximum: 90 }, longitude: { type: 'number', minimum: -180, maximum: 180 } } } } },
        },
        responses: { 201: { description: 'Feedback submitted', content: { 'application/json': { schema: { type: 'object', properties: { feedback: { '$ref': '#/components/schemas/CommunityFeedback' } } } } } }, 400: { '$ref': '#/components/responses/ValidationError' } },
      },
    },
    '/feedback/{id}': {
      patch: {
        summary: 'Update/resolve feedback (ADMIN, COMMITTEE)',
        tags: ['Feedback'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: {
          content: { 'application/json': { schema: { type: 'object', properties: { status: { type: 'string', enum: ['OPEN', 'UNDER_REVIEW', 'RESOLVED', 'CLOSED'] }, priority: { type: 'string', enum: ['LOW', 'NORMAL', 'HIGH', 'URGENT'] }, responseNotes: { type: 'string', maxLength: 5000 } } } } },
        },
        responses: { 200: { description: 'Updated' }, 400: { '$ref': '#/components/responses/ValidationError' }, 403: { '$ref': '#/components/responses/Forbidden' }, 404: { description: 'Feedback not found' } },
      },
      delete: {
        summary: 'Delete feedback (ADMIN only)',
        tags: ['Feedback'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 204: { description: 'Deleted' }, 403: { '$ref': '#/components/responses/Forbidden' }, 404: { description: 'Feedback not found' } },
      },
    },
    '/feedback/stats': {
      get: {
        summary: 'Feedback summary statistics',
        tags: ['Feedback'],
        responses: { 200: { description: 'Feedback statistics' }, 401: { '$ref': '#/components/responses/Unauthorized' } },
      },
    },
    '/households': {
      get: {
        summary: 'List households (community-scoped)',
        tags: ['Households'],
        parameters: [
          { name: 'active', in: 'query', schema: { type: 'boolean' } },
          { name: 'waterPointId', in: 'query', schema: { type: 'integer' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 100 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: { 200: { description: 'Paginated household list' }, 401: { '$ref': '#/components/responses/Unauthorized' } },
      },
      post: {
        summary: 'Register a household (ADMIN, COMMITTEE)',
        tags: ['Households'],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['headOfHouseholdName'], properties: { headOfHouseholdName: { type: 'string', minLength: 1, maxLength: 120 }, phone: { type: 'string' }, membersCount: { type: 'integer', minimum: 1, maximum: 50, default: 1 }, communityId: { type: 'integer', description: 'Required for ADMIN; overridden for other roles' }, waterPointId: { type: 'integer', minimum: 1 }, notes: { type: 'string', maxLength: 5000 } } } } },
        },
        responses: { 201: { description: 'Household registered', content: { 'application/json': { schema: { type: 'object', properties: { household: { '$ref': '#/components/schemas/Household' } } } } } }, 400: { '$ref': '#/components/responses/ValidationError' }, 403: { '$ref': '#/components/responses/Forbidden' } },
      },
    },
    '/households/{id}': {
      patch: {
        summary: 'Update a household (ADMIN, COMMITTEE)',
        tags: ['Households'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: {
          content: { 'application/json': { schema: { type: 'object', properties: { headOfHouseholdName: { type: 'string', minLength: 1, maxLength: 120 }, phone: { type: 'string' }, membersCount: { type: 'integer', minimum: 1, maximum: 50 }, waterPointId: { type: 'integer', minimum: 1 }, active: { type: 'boolean' }, notes: { type: 'string', maxLength: 5000 } } } } },
        },
        responses: { 200: { description: 'Updated' }, 400: { '$ref': '#/components/responses/ValidationError' }, 403: { '$ref': '#/components/responses/Forbidden' }, 404: { description: 'Household not found' } },
      },
      delete: {
        summary: 'Delete a household (ADMIN only)',
        tags: ['Households'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 204: { description: 'Deleted' }, 403: { '$ref': '#/components/responses/Forbidden' }, 404: { description: 'Household not found' } },
      },
    },
    '/households/stats': {
      get: {
        summary: 'Household statistics',
        tags: ['Households'],
        responses: { 200: { description: 'Household statistics' }, 401: { '$ref': '#/components/responses/Unauthorized' } },
      },
    },
    '/water-quality/trends': {
      get: {
        summary: 'Water quality trend analysis over time',
        tags: ['Water Quality'],
        parameters: [
          { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'waterPointId', in: 'query', schema: { type: 'integer' } },
        ],
        responses: { 200: { description: 'Water quality trends' }, 401: { '$ref': '#/components/responses/Unauthorized' } },
      },
    },
    '/water-quality/standards': {
      get: {
        summary: 'Configurable local water-quality standards (thresholds and units)',
        tags: ['Water Quality'],
        responses: { 200: { description: 'Standards' }, 401: { '$ref': '#/components/responses/Unauthorized' } },
      },
      put: {
        summary: 'Update default and per-community water-quality standards (ADMIN)',
        tags: ['Water Quality'],
        responses: { 200: { description: 'Standards updated' }, 403: { '$ref': '#/components/responses/Forbidden' } },
      },
    },
    '/maintenance/technician-performance': {
      get: {
        summary: 'Technician performance reports (ADMIN, COMMITTEE)',
        tags: ['Maintenance'],
        parameters: [
          { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
        ],
        responses: { 200: { description: 'Technician performance' }, 401: { '$ref': '#/components/responses/Unauthorized' }, 403: { '$ref': '#/components/responses/Forbidden' } },
      },
    },
    '/audit-logs/dashboard': {
      get: {
        summary: 'Advanced audit dashboard statistics (ADMIN only)',
        tags: ['Audit'],
        parameters: [
          { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
        ],
        responses: { 200: { description: 'Audit dashboard statistics' }, 401: { '$ref': '#/components/responses/Unauthorized' }, 403: { '$ref': '#/components/responses/Forbidden' } },
      },
    },
    '/backup/status': {
      get: {
        summary: 'Backup monitoring dashboard (ADMIN only)',
        tags: ['Backup'],
        responses: { 200: { description: 'Backup status' }, 401: { '$ref': '#/components/responses/Unauthorized' }, 403: { '$ref': '#/components/responses/Forbidden' } },
      },
    },
    '/water-points/map': {
      get: {
        summary: 'List water points with map data (community-scoped)',
        tags: ['Water Points'],
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['OPERATIONAL', 'MAINTENANCE', 'INACTIVE', 'PERMANENTLY_CLOSED'] } },
          { name: 'woreda', in: 'query', schema: { type: 'string' } },
          { name: 'kebele', in: 'query', schema: { type: 'string' } },
        ],
        responses: { 200: { description: 'Water points with map data' }, 401: { '$ref': '#/components/responses/Unauthorized' } },
      },
    },
    '/water-points/monitoring-report': {
      get: {
        summary: 'Water point monitoring report (community-scoped)',
        tags: ['Water Points'],
        responses: { 200: { description: 'Monitoring report' }, 401: { '$ref': '#/components/responses/Unauthorized' } },
      },
    },
    '/water-points/{id}/measurements': {
      get: {
        summary: 'Water level measurements for a water point (community-scoped)',
        tags: ['Water Points'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: 'Measurements list' }, 401: { '$ref': '#/components/responses/Unauthorized' }, 403: { '$ref': '#/components/responses/Forbidden' }, 404: { description: 'Water point not found' } },
      },
      post: {
        summary: 'Record a water level measurement (ADMIN, COMMITTEE)',
        tags: ['Water Points'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['waterLevelPercent'], properties: { waterLevelPercent: { type: 'integer', minimum: 0, maximum: 100 }, measuredAt: { type: 'string', format: 'date-time' }, notes: { type: 'string', maxLength: 5000 }, clientOperationId: { type: 'string', format: 'uuid' } } } } },
        },
        responses: { 201: { description: 'Measurement recorded' }, 200: { description: 'Idempotent replay' }, 400: { '$ref': '#/components/responses/ValidationError' }, 403: { '$ref': '#/components/responses/Forbidden' }, 404: { description: 'Water point not found' } },
      },
    },
    '/water-points/{id}/status-history': {
      get: {
        summary: 'Water point status change history (community-scoped)',
        tags: ['Water Points'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }, { name: 'limit', in: 'query', schema: { type: 'integer', default: 100 } }, { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } }],
        responses: { 200: { description: 'Status history' }, 401: { '$ref': '#/components/responses/Unauthorized' }, 403: { '$ref': '#/components/responses/Forbidden' }, 404: { description: 'Water point not found' } },
      },
    },
    '/water-points/{id}/maintenance-history': {
      get: {
        summary: 'Water point maintenance history (community-scoped)',
        tags: ['Water Points'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }, { name: 'limit', in: 'query', schema: { type: 'integer', default: 100 } }, { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } }],
        responses: { 200: { description: 'Maintenance history' }, 401: { '$ref': '#/components/responses/Unauthorized' }, 403: { '$ref': '#/components/responses/Forbidden' }, 404: { description: 'Water point not found' } },
      },
    },
    '/schedules/stats': {
      get: {
        summary: 'Distribution schedule statistics (community-scoped)',
        tags: ['Schedules'],
        responses: { 200: { description: 'Schedule statistics' }, 401: { '$ref': '#/components/responses/Unauthorized' } },
      },
    },
    '/schedules/report': {
      get: {
        summary: 'Distribution schedule CSV report (community-scoped)',
        tags: ['Schedules'],
        responses: { 200: { description: 'Schedule report' }, 401: { '$ref': '#/components/responses/Unauthorized' } },
      },
    },
    '/reports/{id}/history': {
      get: {
        summary: 'Community report status change history (community-scoped)',
        tags: ['Reports'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: 'Report history' }, 401: { '$ref': '#/components/responses/Unauthorized' }, 403: { '$ref': '#/components/responses/Forbidden' }, 404: { description: 'Report not found' } },
      },
    },
    '/maintenance/inventory': {
      get: {
        summary: 'List spare parts inventory (community-scoped)',
        tags: ['Maintenance'],
        responses: { 200: { description: 'Inventory list' }, 401: { '$ref': '#/components/responses/Unauthorized' } },
      },
    },
    '/auth/users/pending': {
      get: {
        summary: 'List pending user registrations (ADMIN only)',
        tags: ['Auth'],
        responses: { 200: { description: 'Pending users list' }, 401: { '$ref': '#/components/responses/Unauthorized' }, 403: { '$ref': '#/components/responses/Forbidden' } },
      },
    },
    '/auth/users/:id/activity': {
      get: {
        summary: 'User activity history (ADMIN only)',
        tags: ['Auth'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: 'User activity' }, 401: { '$ref': '#/components/responses/Unauthorized' }, 403: { '$ref': '#/components/responses/Forbidden' }, 404: { description: 'User not found' } },
      },
    },
    '/auth/users/lockouts': {
      get: {
        summary: 'List active login lockouts (ADMIN only)',
        tags: ['Auth'],
        responses: { 200: { description: 'Lockout list' }, 401: { '$ref': '#/components/responses/Unauthorized' }, 403: { '$ref': '#/components/responses/Forbidden' } },
      },
    },
    '/auth/admin/email-status': {
      get: {
        summary: 'Email delivery configuration and recent attempts (ADMIN)',
        tags: ['Auth'],
        responses: { 200: { description: 'Email status' }, 403: { '$ref': '#/components/responses/Forbidden' } },
      },
    },
    '/auth/admin/email-test': {
      post: {
        summary: 'Send a test email to verify outbound delivery (ADMIN)',
        tags: ['Auth'],
        responses: { 200: { description: 'Delivery status' }, 403: { '$ref': '#/components/responses/Forbidden' } },
      },
    },
    '/auth/users/{id}/recovery-history': {
      get: {
        summary: 'Account recovery audit history (ADMIN)',
        tags: ['Auth'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: 'Recovery history' }, 403: { '$ref': '#/components/responses/Forbidden' } },
      },
    },
    '/procurement/suppliers': {
      get: { summary: 'List suppliers (community-scoped)', tags: ['Procurement'], responses: { 200: { description: 'Supplier list' }, 401: { '$ref': '#/components/responses/Unauthorized' } } },
      post: { summary: 'Create a supplier (ADMIN, COMMITTEE)', tags: ['Procurement'], responses: { 201: { description: 'Supplier created' }, 400: { description: 'Validation error' }, 401: { '$ref': '#/components/responses/Unauthorized' } } },
    },
    '/procurement/suppliers/{id}': {
      patch: { summary: 'Update a supplier (ADMIN, COMMITTEE)', tags: ['Procurement'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'Supplier updated' }, 403: { '$ref': '#/components/responses/Forbidden' }, 404: { description: 'Supplier not found' } } },
    },
    '/procurement/purchase-orders': {
      get: { summary: 'List purchase orders (community-scoped)', tags: ['Procurement'], responses: { 200: { description: 'Purchase order list' }, 401: { '$ref': '#/components/responses/Unauthorized' } } },
      post: { summary: 'Create a draft purchase order (ADMIN, COMMITTEE)', tags: ['Procurement'], responses: { 201: { description: 'Purchase order created' }, 400: { description: 'Validation error' } } },
    },
    '/procurement/purchase-orders/{id}': {
      patch: { summary: 'Advance a purchase order status; RECEIVED adds stock (ADMIN, COMMITTEE)', tags: ['Procurement'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'Purchase order updated' }, 403: { '$ref': '#/components/responses/Forbidden' } } },
    },
    '/uploads': {
      post: { summary: 'Upload a base64-encoded file (images/PDF), returns a private reference', tags: ['Uploads'], responses: { 201: { description: 'File stored' }, 400: { description: 'Invalid payload or type mismatch' }, 413: { description: 'File too large' } } },
    },
    '/uploads/{name}': {
      get: { summary: 'Retrieve an uploaded file (authenticated)', tags: ['Uploads'], parameters: [{ name: 'name', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'File content' }, 404: { description: 'File not found' } } },
    },
    '/maintenance/records/{recordId}/approve': {
      post: { summary: 'Supervisor approval of a completed job card (ADMIN, COMMITTEE)', tags: ['Maintenance'], parameters: [{ name: 'recordId', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'Job card approved' }, 409: { description: 'Already approved or not completed' } } },
    },
    '/maintenance/technician-availability': {
      get: { summary: 'Technician availability calendar (ADMIN, COMMITTEE)', tags: ['Maintenance'], responses: { 200: { description: 'Open assignments' } } },
    },
    '/maintenance/downtime': {
      get: { summary: 'Equipment downtime summary', tags: ['Maintenance'], responses: { 200: { description: 'Downtime metrics' } } },
    },
    '/households/coverage': {
      get: { summary: 'Service coverage report', tags: ['Households'], responses: { 200: { description: 'Coverage metrics' } } },
    },
    '/households/{id}/verify': {
      post: { summary: 'Mark a household beneficiary as verified (ADMIN, COMMITTEE)', tags: ['Households'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'Household verified' } } },
    },
    '/households/{id}/access-logs': {
      get: { summary: 'List a household access history', tags: ['Households'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'Access logs' } } },
      post: { summary: 'Record a household access/service event (ADMIN, COMMITTEE, TECHNICIAN)', tags: ['Households'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 201: { description: 'Access log created' } } },
    },
    '/reports/{id}/satisfaction': {
      post: { summary: 'Reporter rates a resolved report (1-5)', tags: ['Reports'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'Rating recorded' }, 403: { description: 'Not the reporter' }, 409: { description: 'Report not resolved' } } },
    },
    '/reports/track/{reference}': {
      get: { summary: 'Public report tracking by reference number (no auth)', tags: ['Reports'], parameters: [{ name: 'reference', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Public report status' }, 404: { description: 'No report for reference' } } },
    },
  },
  tags: [
    { name: 'Health', description: 'Liveness and readiness probes' },
    { name: 'Auth', description: 'Registration, login, password management, user administration' },
    { name: 'Communities', description: 'Community CRUD (admin-managed)' },
    { name: 'Water Points', description: 'Water source inventory and status lifecycle' },
    { name: 'Schedules', description: 'Distribution schedule workflow' },
    { name: 'Reports', description: 'Community report workflow' },
    { name: 'Maintenance', description: 'Maintenance request and repair workflow' },
    { name: 'Water Quality', description: 'Water quality test recording and independent review' },
    { name: 'Inspections', description: 'Preventive water point inspection checklists' },
    { name: 'Announcements', description: 'Community announcements' },
    { name: 'Notifications', description: 'Per-user in-app notification feed' },
    { name: 'Dashboard', description: 'Summary metrics and analytics' },
    { name: 'Audit', description: 'Append-only audit log search (admin-only)' },
    { name: 'Integrations', description: 'SMS/USSD inbound webhook adapters' },
    { name: 'Feedback', description: 'Community feedback: satisfaction surveys, complaints, service ratings' },
    { name: 'Households', description: 'Household registration for distribution planning' },
    { name: 'Backup', description: 'Backup monitoring and status' },
    { name: 'Procurement', description: 'Suppliers and purchase orders' },
    { name: 'Uploads', description: 'Secure base64 file uploads (private, authenticated retrieval)' },
  ],
};

module.exports = spec;
