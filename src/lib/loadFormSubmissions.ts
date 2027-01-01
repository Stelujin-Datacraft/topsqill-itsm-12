const PAGE_SIZE = 500;

type SubmissionClient = {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        order: (column: string, options?: { ascending?: boolean }) => {
          range: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
        };
      };
    };
  };
};

/** Loads every submission for a form. The API returns at most 1000 rows per request. */
export async function loadFormSubmissions(
  client: SubmissionClient,
  formId: string,
  columns = 'id, submission_ref_id, submission_data',
): Promise<Array<Record<string, unknown>>> {
  const rows: Array<Record<string, unknown>> = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await client
      .from('form_submissions')
      .select(columns)
      .eq('form_id', formId)
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(error.message || 'Failed to load records');
    const page = Array.isArray(data) ? data as Array<Record<string, unknown>> : [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}
