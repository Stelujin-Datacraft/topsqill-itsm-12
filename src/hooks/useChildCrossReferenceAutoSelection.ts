import { useState, useEffect } from 'react';
import { backend as supabase } from '@/services/api';

interface AutoSelectedRecord {
  id: string;
  submission_ref_id: string;
  form_id: string;
  displayData: Record<string, any>;
}

interface UseChildCrossReferenceAutoSelectionProps {
  currentFormId: string;
  currentSubmissionId?: string;
  parentFormId?: string;
  crossReferenceFieldId?: string;
  displayColumns?: string[];
  enabled?: boolean;
  matchConfiguredFieldOnly?: boolean;
}

export function useChildCrossReferenceAutoSelection({
  currentFormId,
  currentSubmissionId,
  parentFormId,
  crossReferenceFieldId,
  displayColumns = [],
  enabled = true,
  matchConfiguredFieldOnly = false,
}: UseChildCrossReferenceAutoSelectionProps) {
  const [autoSelectedRecords, setAutoSelectedRecords] = useState<AutoSelectedRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !currentFormId || !parentFormId || !currentSubmissionId) {
      setAutoSelectedRecords([]);
      return;
    }

    let active = true;
    const fetchAutoSelectedRecords = async () => {
      try {
        setLoading(true);
        setError(null);

        console.log('Fetching auto-selected records for:', {
          currentFormId,
          currentSubmissionId,
          parentFormId,
          crossReferenceFieldId
        });

        // Get the current submission ref ID for comparison
        const currentSubmissionRefId = await supabase
          .from('form_submissions')
          .select('submission_ref_id')
          .eq('id', currentSubmissionId)
          .single();

        console.log('Current submission ref ID:', currentSubmissionRefId?.data?.submission_ref_id);

        // Query all submissions from the parent form
        const { data: parentSubmissions, error: submissionsError } = await supabase
          .from('form_submissions')
          .select('id, submission_ref_id, submission_data')
          .eq('form_id', parentFormId);

        if (submissionsError) {
          throw submissionsError;
        }

        console.log('Found parent submissions:', parentSubmissions?.length);

        // Find submissions that have selected the current record
        const matchingSubmissions: AutoSelectedRecord[] = [];

        if (parentSubmissions) {
          for (const submission of parentSubmissions) {
            const submissionData = submission.submission_data as Record<string, any>;
            
            // Look for cross-reference field in submission data
            let foundCurrentRecord = false;
            
            // Check all fields in submission data for cross-reference arrays
            for (const [fieldKey, fieldValue] of Object.entries(submissionData)) {
              if (matchConfiguredFieldOnly && fieldKey !== crossReferenceFieldId) continue;
              if (Array.isArray(fieldValue)) {
                console.log(`Checking field ${fieldKey} with ${fieldValue.length} items for current submission`);
                
                // Check if this array contains our current submission
                const containsCurrentRecord = fieldValue.some(item => {
                  if (typeof item === 'object' && item !== null) {
                    // Handle object format {id, submission_ref_id, displayData}
                    const ref = currentSubmissionRefId.data?.submission_ref_id;
                    const matches = item.id === currentSubmissionId || (ref && item.submission_ref_id === ref);
                    console.log(`Checking item:`, item, 'matches:', matches);
                    return matches;
                  } else {
                    // Handle simple ID format
                    const ref = currentSubmissionRefId.data?.submission_ref_id;
                    const matches = item === currentSubmissionId || (ref && item === ref);
                    console.log(`Checking simple item:`, item, 'matches:', matches);
                    return matches;
                  }
                });

                if (containsCurrentRecord) {
                  console.log(`Found current record in field ${fieldKey}`);
                  foundCurrentRecord = true;
                  break;
                }
              }
            }

            if (foundCurrentRecord) {
              // Keep the full submission so a cross-reference filter can read fields that are not display columns.
              const displayData: Record<string, any> = { ...submissionData };
              
              if (displayColumns.length > 0) {
                for (const column of displayColumns) {
                  if (displayData[column] === undefined || displayData[column] === null || displayData[column] === '') {
                    displayData[column] = '-';
                  }
                }
              }

              matchingSubmissions.push({
                id: submission.id,
                submission_ref_id: submission.submission_ref_id || `SUB-${submission.id.slice(0, 8)}`,
                form_id: parentFormId,
                displayData
              });
            }
          }
        }

        console.log('Auto-selected records found:', matchingSubmissions.length);
        if (active) setAutoSelectedRecords(matchingSubmissions);

      } catch (err) {
        console.error('Error fetching auto-selected records:', err);
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to fetch auto-selected records');
          setAutoSelectedRecords([]);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    fetchAutoSelectedRecords();
    return () => { active = false; };
  }, [currentFormId, currentSubmissionId, parentFormId, crossReferenceFieldId, displayColumns, enabled, matchConfiguredFieldOnly]);

  const updateRecord = (recordId: string, displayData: Record<string, unknown>) => {
    setAutoSelectedRecords(records => records.map(record => (
      record.id === recordId ? { ...record, displayData } : record
    )));
  };

  const refetch = () => {
    if (enabled && currentFormId && parentFormId && currentSubmissionId) {
      console.log('Manually refetching auto-selected records...');
      // Force re-execution by clearing state and re-triggering the effect
      setAutoSelectedRecords([]);
      setLoading(true);
      setError(null);
      
      // Re-execute the fetch function
      const fetchAutoSelectedRecords = async () => {
        try {
          setLoading(true);
          setError(null);

          console.log('Fetching auto-selected records for:', {
            currentFormId,
            currentSubmissionId,
            parentFormId,
            crossReferenceFieldId
          });

          // Get the current submission ref ID for comparison
          const currentSubmissionRefId = await supabase
            .from('form_submissions')
            .select('submission_ref_id')
            .eq('id', currentSubmissionId)
            .single();

          console.log('Current submission ref ID:', currentSubmissionRefId?.data?.submission_ref_id);

          // Query all submissions from the parent form
          const { data: parentSubmissions, error: submissionsError } = await supabase
            .from('form_submissions')
            .select('id, submission_ref_id, submission_data')
            .eq('form_id', parentFormId);

          if (submissionsError) {
            throw submissionsError;
          }

          console.log('Found parent submissions:', parentSubmissions?.length);

          // Find submissions that have selected the current record
          const matchingSubmissions: AutoSelectedRecord[] = [];

          if (parentSubmissions) {
            for (const submission of parentSubmissions) {
              const submissionData = submission.submission_data as Record<string, any>;
              
              // Look for cross-reference field in submission data
              let foundCurrentRecord = false;
              
              // Check all fields in submission data for cross-reference arrays
              for (const [fieldKey, fieldValue] of Object.entries(submissionData)) {
                if (Array.isArray(fieldValue)) {
                  console.log(`Checking field ${fieldKey} with ${fieldValue.length} items for current submission`);
                  
                  // Check if this array contains our current submission
                  const containsCurrentRecord = fieldValue.some(item => {
                    if (typeof item === 'object' && item !== null) {
                      // Handle object format {id, submission_ref_id, displayData}
                      const matches = item.id === currentSubmissionId || 
                                     item.submission_ref_id === currentSubmissionRefId?.data?.submission_ref_id;
                      console.log(`Checking item:`, item, 'matches:', matches);
                      return matches;
                    } else {
                      // Handle simple ID format
                      const matches = item === currentSubmissionId || item === currentSubmissionRefId?.data?.submission_ref_id;
                      console.log(`Checking simple item:`, item, 'matches:', matches);
                      return matches;
                    }
                  });

                  if (containsCurrentRecord) {
                    console.log(`Found current record in field ${fieldKey}`);
                    foundCurrentRecord = true;
                    break;
                  }
                }
              }

              if (foundCurrentRecord) {
                // Create display data from submission data
                const displayData: Record<string, any> = {};
                
                if (displayColumns.length > 0) {
                  for (const column of displayColumns) {
                    displayData[column] = submissionData[column] || '-';
                  }
                } else {
                  // If no display columns specified, include basic submission data
                  displayData.submission_data = submissionData;
                }

                matchingSubmissions.push({
                  id: submission.id,
                  submission_ref_id: submission.submission_ref_id || `SUB-${submission.id.slice(0, 8)}`,
                  form_id: parentFormId,
                  displayData
                });
              }
            }
          }

          console.log('Auto-selected records found:', matchingSubmissions.length);
          setAutoSelectedRecords(matchingSubmissions);

        } catch (err) {
          console.error('Error fetching auto-selected records:', err);
          setError(err instanceof Error ? err.message : 'Failed to fetch auto-selected records');
          setAutoSelectedRecords([]);
        } finally {
          setLoading(false);
        }
      };

      fetchAutoSelectedRecords();
    }
  };

  return {
    autoSelectedRecords,
    updateRecord,
    loading,
    error,
    refetch
  };
}