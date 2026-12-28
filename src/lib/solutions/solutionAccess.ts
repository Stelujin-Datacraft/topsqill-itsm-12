import { canUse, canView, type AccessLevel } from '@/lib/entitlements/modules';
import { levelOfRow } from '@/lib/entitlements/console';
import type { Solution } from '@/lib/solutions/solutionBoard';

export interface SolutionGrantAccess {
  catalogSolutionId: string;
  name: string;
  installedSolutionId: string | null;
  projectId: string | null;
  level: AccessLevel;
  source: string | null;
  endsAt: string | null;
  graceDays: number | null;
}

export function isInstalledSolution(solution: Pick<Solution, 'catalog_solution_id'>): boolean {
  return !!solution.catalog_solution_id;
}

export function grantForSolution(
  solution: Pick<Solution, 'id' | 'catalog_solution_id'>,
  grants: SolutionGrantAccess[],
): SolutionGrantAccess | undefined {
  if (solution.catalog_solution_id) {
    return grants.find((grant) => grant.catalogSolutionId === solution.catalog_solution_id);
  }
  return grants.find((grant) => grant.installedSolutionId === solution.id);
}

export function levelForSolution(
  solution: Pick<Solution, 'id' | 'catalog_solution_id'>,
  grants: SolutionGrantAccess[],
  enforced: boolean,
): AccessLevel {
  if (!enforced || !isInstalledSolution(solution)) return 'full';
  return grantForSolution(solution, grants)?.level ?? 'none';
}

/** Installed copies disappear after revoke; locally created solutions always stay. */
export function visibleSolutions(
  solutions: Solution[],
  grants: SolutionGrantAccess[],
  enforced: boolean,
): Solution[] {
  if (!enforced) return solutions;
  return solutions.filter((solution) => canView(levelForSolution(solution, grants, enforced)));
}

export function canManageInstalledSolution(
  solution: Pick<Solution, 'id' | 'catalog_solution_id'>,
  grants: SolutionGrantAccess[],
  enforced: boolean,
): boolean {
  return canUse(levelForSolution(solution, grants, enforced));
}

export function formHiddenByGrant(formId: string, hiddenFormIds: string[] | undefined): boolean {
  return !!hiddenFormIds?.includes(formId);
}

export function formReadOnlyByGrant(formId: string, readOnlyFormIds: string[] | undefined): boolean {
  return !!readOnlyFormIds?.includes(formId);
}

export function activeSolutionGrantCount(
  grants: Array<{ status: string; starts_at: string; ends_at: string | null; grace_days: number }>,
  at: Date = new Date(),
): number {
  return grants.filter((grant) => {
    const level = levelOfRow(grant, at);
    return level === 'full' || level === 'grace';
  }).length;
}
