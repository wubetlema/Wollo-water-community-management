# Wollo Water community field validation

## Purpose and limits

Use this guide to evaluate whether intended users can complete real system tasks on the devices and network conditions they use. This is a formative usability pilot, not proof that the system is effective across all rural communities. Do not describe the system as community-validated until sessions have actually been conducted and results recorded.

## Participants

Recruit volunteers from the intended user groups:

- Community members who would submit water problem reports or check distribution information.
- Water committee members who manage sources, measurements, schedules, reports, and announcements.
- Technicians who receive and update maintenance work.
- Administrators who manage communities, users, and reports.

For an initial usability pilot, aim for 4–6 people in each available role group. This small sample is for discovering usability problems, not making population-wide claims. Record which roles and communities were represented, and state clearly when a role group was not tested.

## Before each session

1. Obtain permission from the relevant community or organization and explain the purpose, duration, and how notes will be used.
2. Ask for informed, voluntary participation. Participants can skip a question or stop at any time without consequences.
3. Use a test database with fictitious households, contacts, water points, and reports. Do not enter real resident names, passwords, phone numbers, health details, or water-test records into a demonstration environment.
4. Provide the session in the participant’s preferred language where possible. Use an interpreter if needed, and record that translation was used.
5. Test on the participant’s usual device when practical. Include a low-connectivity or offline session for field workers if the device and browser support it.
6. Ask the participant to think aloud. The facilitator should observe and avoid coaching unless needed to prevent a harmful or irreversible action.

## Suggested tasks

Give participants a short scenario and ask them to complete the task without step-by-step instructions. Use only fictitious data.

### Community member

- Find the next distribution schedule for their community.
- Submit a report that a water point is damaged and note what happens after submission.
- Find the status of a submitted report.

### Committee member

- Find a water point and record a manual water-level measurement.
- Create a distribution schedule and identify a scheduling conflict.
- Review a pending community report and assign it to the correct person.
- Record an unsafe water-test result and explain the displayed precautionary status.

### Technician

- Find an assigned maintenance request.
- Update progress, record repair work and parts used, and complete the work.
- Identify which requests are overdue or not assigned to them.

### Administrator

- Find a community and review a pending registration.
- Find the audit history for a water point or maintenance request.
- Locate a report or distribution statistic for a chosen date range.

### Offline field task (where relevant)

- Disconnect the device from the network, record a water-level measurement or inspection, and confirm it appears in the synchronization queue.
- Restore connectivity, synchronize, and confirm the record appears once in the database-backed view.
- If the server rejects a queued record, identify the conflict and explain the next action.

Do not ask participants to make actual water-safety decisions. The application is for recording and managing information; public-health decisions must follow qualified local guidance.

## What to record

Use participant codes such as `CM-01`, `TECH-02`, and `ADMIN-01`, not names. For every task, record:

| Field | What to enter |
| --- | --- |
| Participant code / role | Anonymous code and user role |
| Task | Task number or short name |
| Outcome | Completed independently / completed with help / not completed |
| Time | Approximate seconds or minutes |
| Errors or detours | What went wrong, without personal data |
| Assistance | Whether the facilitator had to help |
| Participant comment | Short quote only with permission; otherwise paraphrase |
| Severity | Critical, major, or minor usability issue |

Also record device type, browser, language, network condition, and whether the participant has used a similar system before. Do not record passwords, authentication tokens, or unnecessary personal information.

## Short participant feedback form

Ask participants to rate each statement from **1 (strongly disagree) to 5 (strongly agree)**, or mark “not applicable.” Read the statements aloud if needed.

1. I could find the information I needed.
2. The labels and instructions were understandable in my preferred language.
3. I could tell whether an action had succeeded or needed attention.
4. I felt confident that I was working with the correct community and water point.
5. I could use the application on my device without excessive scrolling or zooming.
6. The offline queue and synchronization status were understandable (if tested).
7. The safety status and review steps for water-quality results were clear (if tested).

Ask three open questions:

- What was the most difficult part?
- What information or feature was missing?
- What is one change that would make this easier to use?

## Summarize findings

For each role and task, report the number who completed independently, needed help, or could not complete it. Report the median completion time and count of critical/major/minor issues. Group repeated issues, include a short anonymous example, and identify an owner and priority for each proposed fix. Distinguish observed results from facilitator interpretation.

Do not combine scores across roles if some groups were not tested. Do not claim statistical significance or broad community acceptance from a small pilot. After correcting critical issues, run another round with participants from the affected roles and document what changed.

## Results record

Copy and complete this summary after sessions:

- Date range and location(s):
- Communities/organizations represented:
- Participants by role (counts only):
- Languages and interpreters used:
- Devices, browsers, and network conditions:
- Tasks completed independently / with help / not completed:
- Critical issues observed:
- Major issues observed:
- Minor issues observed:
- Repeated participant suggestions:
- Changes made after the pilot:
- Follow-up evaluation date/results:
- Limitations and groups not represented:
