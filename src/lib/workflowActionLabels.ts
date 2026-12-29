export const WORKFLOW_ACTIONS: Record<string, { label: string; description: string }> = {
  send_notification: {
    label: 'Send Email, Chat Message or Notification',
    description: 'Notify users by email or in the application, or post in a Slack or Microsoft Teams channel.',
  },
  change_field_value: {
    label: 'Update Fields in Parent or Other Records',
    description: 'Update fields in the parent record that started this workflow or in another form. Use filters to select which records to update.',
  },
  create_record: {
    label: 'Create Independent Record (No Parent Link)',
    description: 'Add a new record to a form. The new record is stored independently of the parent record.',
  },
  create_linked_record: {
    label: 'Create New Child Record for Parent',
    description: 'Add a new child record and link it to the parent record.',
  },
  link_existing_record: {
    label: 'Link Existing Child Record to Parent',
    description: 'Find existing child records using filters and link every matching record to the parent record.',
  },
  update_linked_records: {
    label: 'Update Child Records from Parent',
    description: 'Update the child records linked to the parent using the parent\'s values or values you specify.',
  },
  create_combination_records: {
    label: 'Create Child Records from One or Two Cross-Reference Lookups',
    description: "Use records selected in the current record to create child records. Choose one Cross-Reference Lookup to create a child for each record, or two Cross-Reference Lookups to create a child for every pair.",
  },
  trigger_automation: {
    label: 'Run Workflow or Automation',
    description: 'Run another workflow, a data feed, an integration, or a SQL query.',
  },
};
