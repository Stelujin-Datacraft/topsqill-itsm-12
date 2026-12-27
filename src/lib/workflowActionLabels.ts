export const WORKFLOW_ACTIONS: Record<string, { label: string; description: string }> = {
  send_notification: {
    label: 'Send Email or Notification',
    description: 'Notify users by email or with a message in the application.',
  },
  change_field_value: {
    label: 'Update Fields in Records',
    description: 'Change one or more field values in existing records.',
  },
  create_record: {
    label: 'Create a Separate Record',
    description: 'Add a new record to another form without linking it to the current record.',
  },
  create_linked_record: {
    label: 'Create and Link a New Record',
    description: 'Add a new record to another form and connect it to the current record.',
  },
  link_existing_record: {
    label: 'Link an Existing Record',
    description: 'Find a matching record that already exists and connect it to the current record.',
  },
  update_linked_records: {
    label: 'Copy Data to Linked Records',
    description: 'Copy values from the current record into the records linked to it.',
  },
  create_combination_records: {
    label: 'Create Records for Combinations',
    description: 'Create a new record for each combination of linked records. For example, 2 users and 3 devices produce 6 records.',
  },
  trigger_automation: {
    label: 'Run Workflow or Automation',
    description: 'Run another workflow, a data feed, an integration, or a SQL query.',
  },
};
