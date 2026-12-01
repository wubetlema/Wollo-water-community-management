// help centre — role-specific guides, instructions, and support.
function showHelpCentre() {
  var role = currentUser ? currentUser.role : 'COMMUNITY';
  var sections = [];

  sections.push('<h3>' + esc(t('Getting started')) + '</h3><p>' + esc(t('Sign in with your email and password. Your community committee must approve new accounts before access is granted. Use the sidebar to navigate between pages.')) + '</p>');

  if (role === 'ADMIN' || role === 'COMMITTEE') {
    sections.push('<h3>' + esc(t('Water point registration')) + '</h3><p>' + esc(t('Go to Water points and click Add water point. Enter the name, type, location, and optional GPS coordinates. Set the operating status and low-water threshold. Use the Edit button to update equipment details, warranty, and maintenance intervals.')) + '</p>');
    sections.push('<h3>' + esc(t('Distribution schedules')) + '</h3><p>' + esc(t('Go to Distribution schedule and click Create schedule. Select a water point, date, start/end time, and community group. Start the schedule when ready, record actual litres and households served, then complete it. Overlapping schedules for the same point or group are blocked.')) + '</p>');
    sections.push('<h3>' + esc(t('Maintenance workflow')) + '</h3><p>' + esc(t('Go to Maintenance to review requests. Assign a technician, start work, then record the repair with parts used and cost. Spare parts are deducted from inventory automatically. Review the preventive maintenance panel for upcoming service dates.')) + '</p>');
    sections.push('<h3>' + esc(t('Water quality safety')) + '</h3><p>' + esc(t('Record test results under a water point\'s Quality tests tab. An unsafe result immediately marks the source as DO NOT USE. A different qualified reviewer must verify or reject the test. Only a verified SAFE test dated after the latest unsafe test can clear the restriction.')) + '</p>');
    sections.push('<h3>' + esc(t('Community reports')) + '</h3><p>' + esc(t('Review resident reports, assign them to committee members or technicians, and resolve with notes. Use the priority button to escalate urgent issues. Reopen resolved reports if the problem returns.')) + '</p>');
  }

  if (role === 'TECHNICIAN') {
    sections.push('<h3>' + esc(t('Assigned maintenance')) + '</h3><p>' + esc(t('Go to Maintenance to see requests assigned to you. Click Start to begin work, then Record repair to log the work description, parts used, cost, and completion time.')) + '</p>');
    sections.push('<h3>' + esc(t('Spare parts')) + '</h3><p>' + esc(t('When recording a repair, select parts from the community inventory. Quantities are deducted automatically and their cost is added to the repair record.')) + '</p>');
  }

  sections.push('<h3>' + esc(t('Community feedback')) + '</h3><p>' + esc(t('Submit feedback, complaints, or satisfaction ratings. Anonymous submissions are supported. Committee members can review, resolve, and track feedback history.')) + '</p>');
  sections.push('<h3>' + esc(t('Households')) + '</h3><p>' + esc(t('Register households with the head of household name, member count, and optional water point link. Use filters to find active or inactive households and export the list as CSV.')) + '</p>');
  sections.push('<h3>' + esc(t('Offline use')) + '</h3><p>' + esc(t('After signing in online, the app caches your workspace. You can queue water-level measurements, inspections, and distribution records while offline. They sync automatically when you reconnect. Review any conflicts in the offline queue panel.')) + '</p>');
  sections.push('<h3>' + esc(t('Troubleshooting')) + '</h3><dl><dt>' + esc(t('The page is blank or not loading')) + '</dt><dd>' + esc(t('Check your internet connection and reload. If you were offline, reconnect so the app can sync and refresh. Clear your browser cache if the problem persists.')) + '</dd><dt>' + esc(t('My changes are not saving')) + '</dt><dd>' + esc(t('Confirm you are online and your session has not expired. If a record was queued offline, open the offline queue panel and sync it. Conflicting records must be reviewed before retrying.')) + '</dd><dt>' + esc(t('I get an "are you sure" or permission error')) + '</dt><dd>' + esc(t('Your role may not allow that action. Ask an administrator or committee member for the required permission.')) + '</dd><dt>' + esc(t('Water point shows the wrong safety status')) + '</dt><dd>' + esc(t('Safety status changes only through verified water-quality tests. Contact a registered qualified reviewer; clearing a DO NOT USE restriction requires public-health authority.')) + '</dd><dt>' + esc(t('CSV export is empty')) + '</dt><dd>' + esc(t('Adjust or clear your filters, then export again. The export only includes rows matching the current view.')) + '</dd></dl>');
  sections.push('<h3>' + esc(t('Frequently asked questions')) + '</h3><dl><dt>' + esc(t('Why can\'t I sign in?')) + '</dt><dd>' + esc(t('Your account may be pending approval. Contact your community committee. If you forgot your password, use the Forgot password link.')) + '</dd><dt>' + esc(t('Why is a water point marked DO NOT USE?')) + '</dt><dd>' + esc(t('An unsafe water quality test was recorded. A qualified reviewer must verify a later SAFE test to clear the restriction.')) + '</dd><dt>' + esc(t('How do I export data?')) + '</dt><dd>' + esc(t('Use the Export CSV button on each management page. The export respects your current filters.')) + '</dd><dt>' + esc(t('Can I use the app offline?')) + '</dt><dd>' + esc(t('Yes. Sign in once while online. Queued records sync when connectivity returns.')) + '</dd></dl>');
  sections.push('<h3>' + esc(t('Contact and support')) + '</h3><p>' + esc(t('For technical issues, contact your system administrator. For community water issues, contact your local water committee. For account access, use the password recovery flow or ask an administrator to reset your password.')) + '</p>');

  document.getElementById('modalEyebrow').textContent = t('HELP CENTRE');
  document.getElementById('modalTitle').textContent = t('Help centre');
  document.getElementById('modalFields').innerHTML = '<div class="help-centre">' + sections.join('') + '</div>';
  document.getElementById('submitModal').hidden = true;
  document.getElementById('modalForm').onsubmit = function(e) { e.preventDefault(); };
  document.getElementById('modalBackdrop').classList.add('open');
  translateDom(document.getElementById('modalBackdrop'));
}