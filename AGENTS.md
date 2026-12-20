For every Amazon analytics request, follow skills/amazon-analytics/SKILL.md. Use only list_datasets, describe_table, preview_records and execute_readonly_sql. Generate read-only SQL for the question. Never modify code or redeploy to answer an analytics question. Restrict access to the authenticated user's imported records. Never use synthetic data as account results.

For development, run npm test before deployment and preserve migration history.
