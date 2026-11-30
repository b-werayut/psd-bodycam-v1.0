# Evidence segment filtering

Approved workflow from the November 30 conversation: choose a camera, choose a date and time range within the last 30 Bangkok calendar dates, choose an overlapping work order, then play a segment directly.

- Keep the range calendar and time fields. Applying a range resets the work-order choice, segment selection, player, and download feedback.
- Before a work order is chosen, show "เลือกใบงาน หรือดูทุกช่วงในเวลาที่เลือก" and do not fetch recordings.
- Query the intersection of the work period and the datepicker range for a selected work order.
- "ดูทุกช่วงในเวลาที่เลือก" clears the work-order filter and queries the complete datepicker range. This remains available when there are no matching work orders or the user cannot read work orders.
- Clip displayed segments to the active range. Split intervals longer than 24 hours into contiguous playable segments, preserving coverage and avoiding duplicate rows.
- Clicking a list row or timeline segment starts playback immediately. Replay and MP4 export use the selected segment's exact bounds.
- A scope, camera, or range change stops playback and clears download feedback. Preserve the scrollable list, aligned desktop panels, and responsive layout.

Recording search may span multiple days; playback requests remain limited to 24 hours. DSS search still uses its existing daysBack contract and filters overlapping results. This change does not claim the vendor itself enforces the playback cap.
