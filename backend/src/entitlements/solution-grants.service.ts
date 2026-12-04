import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseService } from '../supabase/supabase.service';
import { entitlementLevel, type AccessLevel } from './module-catalog';
import { isMissingSchemaError } from './entitlements.service';
import {
  applySolutionInstall,
  planSolutionInstall,
  type CatalogBundle,
  type CatalogFieldRow,
  type CatalogFormRow,
  type CatalogSolutionRow,
  type InstallStore,
  type TargetFormRow,
  type TargetSolutionRow,
} from './solution-install';

export interface SolutionGrantRow {
  organization_id: string;
  catalog_solution_id: string;
  catalog_name: string;
  installed_solution_id: string | null;
  project_id: string | null;
  source: string;
  status: string;
  starts_at: string;
  ends_at: string | null;
  grace_days: number;
}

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

export interface OrgSolutionAccess {
  enforced: boolean;
  grants: SolutionGrantAccess[];
  hiddenFormIds: string[];
  readOnlyFormIds: string[];
}

const CHUNK = 100;

function throwIfError(error: { message: string } | null, fallback: string): void {
  if (error) throw new BadRequestException(error.message || fallback);
}

@Injectable()
export class SolutionGrantsService {
  constructor(@Inject(SupabaseService) private readonly supabase: SupabaseService) {}

  private db() {
    return this.supabase.getServiceClient();
  }

  async getOrgSolutionAccess(organizationId: string, at: Date = new Date()): Promise<OrgSolutionAccess> {
    const db = this.db();
    const grantsResult = await db
      .from('org_solution_grants')
      .select('organization_id, catalog_solution_id, catalog_name, installed_solution_id, project_id, source, status, starts_at, ends_at, grace_days')
      .eq('organization_id', organizationId);
    if (grantsResult.error) {
      if (isMissingSchemaError(grantsResult.error)) {
        return { enforced: false, grants: [], hiddenFormIds: [], readOnlyFormIds: [] };
      }
      throw grantsResult.error;
    }

    const grantRows = (grantsResult.data || []) as SolutionGrantRow[];
    const grantsByCatalog = new Map(grantRows.map((row) => [row.catalog_solution_id, row]));

    const installedResult = await db
      .from('solutions')
      .select('id, name, catalog_solution_id')
      .eq('organization_id', organizationId)
      .not('catalog_solution_id', 'is', null);
    if (installedResult.error && !isMissingSchemaError(installedResult.error)) throw installedResult.error;
    const installed = (installedResult.data || []) as { id: string; name: string; catalog_solution_id: string }[];

    const grants: SolutionGrantAccess[] = grantRows.map((row) => ({
      catalogSolutionId: row.catalog_solution_id,
      name: row.catalog_name,
      installedSolutionId: row.installed_solution_id,
      projectId: row.project_id,
      level: entitlementLevel(row, at),
      source: row.source,
      endsAt: row.ends_at,
      graceDays: row.grace_days,
    }));

    const installedIds = installed.map((row) => row.id);
    const formIdsBySolution = new Map<string, string[]>();
    if (installedIds.length) {
      const links = await this.selectIn(db, 'solution_forms', 'solution_id', installedIds, 'solution_id, form_id');
      for (const link of links as { solution_id: string; form_id: string }[]) {
        const list = formIdsBySolution.get(link.solution_id) || [];
        list.push(link.form_id);
        formIdsBySolution.set(link.solution_id, list);
      }
    }

    const hiddenFormIds: string[] = [];
    const readOnlyFormIds: string[] = [];
    for (const solution of installed) {
      const grant = grantsByCatalog.get(solution.catalog_solution_id);
      const level = grant ? entitlementLevel(grant, at) : 'none';
      const formIds = formIdsBySolution.get(solution.id) || [];
      if (level === 'none') hiddenFormIds.push(...formIds);
      else if (level === 'read_only') readOnlyFormIds.push(...formIds);
    }

    return { enforced: true, grants, hiddenFormIds, readOnlyFormIds };
  }

  async listCatalogCandidates() {
    const db = this.db();
    const solutions = await db
      .from('solutions')
      .select('id, name, description, color, organization_id, project_id, is_catalog, catalog_solution_id, created_at')
      .is('catalog_solution_id', null)
      .order('name');
    if (solutions.error) {
      if (isMissingSchemaError(solutions.error)) {
        throw new BadRequestException('Solution grants are not set up yet. Apply the solution grants migration.');
      }
      throw new BadRequestException(solutions.error.message);
    }
    const rows = (solutions.data || []) as CatalogSolutionRow[];
    const ids = rows.map((row) => row.id);
    const [orgs, projects, links] = await Promise.all([
      db.from('organizations').select('id, name'),
      db.from('projects').select('id, name, organization_id'),
      ids.length ? this.selectIn(db, 'solution_forms', 'solution_id', ids, 'solution_id, form_id') : Promise.resolve([]),
    ]);
    throwIfError(orgs.error, 'Could not list organisations');
    throwIfError(projects.error, 'Could not list projects');
    const orgName = new Map(((orgs.data || []) as { id: string; name: string }[]).map((row) => [row.id, row.name]));
    const projectName = new Map(((projects.data || []) as { id: string; name: string }[]).map((row) => [row.id, row.name]));
    const formCount = new Map<string, number>();
    for (const link of links as { solution_id: string }[]) {
      formCount.set(link.solution_id, (formCount.get(link.solution_id) || 0) + 1);
    }
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      color: row.color,
      organization_id: row.organization_id,
      organization_name: orgName.get(row.organization_id) || row.organization_id,
      project_id: row.project_id,
      project_name: projectName.get(row.project_id) || row.project_id,
      form_count: formCount.get(row.id) || 0,
      is_catalog: !!row.is_catalog,
    }));
  }

  async setCatalog(solutionId: string, isCatalog: boolean, actorId: string, reason: string) {
    const { error } = await this.db().rpc('platform_set_solution_catalog', {
      _solution_id: solutionId,
      _is_catalog: isCatalog,
      _actor: actorId,
      _actor_source: 'console',
      _reason: reason,
    });
    if (error) {
      if (isMissingSchemaError(error)) {
        throw new BadRequestException('Solution grants are not set up yet. Apply the solution grants migration.');
      }
      throw new BadRequestException(error.message);
    }
  }

  async grant(input: {
    organizationId: string;
    catalogSolutionId: string;
    projectId?: string | null;
    source: string;
    status: string;
    endsAt: string | null;
    graceDays: number;
    actorId: string;
    reason: string;
  }) {
    const db = this.db();
    const bundle = await this.loadBundle(input.catalogSolutionId);
    if (!bundle.solution.is_catalog) {
      throw new BadRequestException('Publish this solution as a catalog item before granting it');
    }
    if (bundle.solution.catalog_solution_id) {
      throw new BadRequestException('An installed copy cannot be granted to another organisation');
    }
    if (!bundle.forms.length) {
      throw new BadRequestException('Add at least one form to the solution before granting it');
    }

    const projectId = await this.resolveProjectId(input.organizationId, input.projectId);
    const [solutions, forms] = await Promise.all([
      db.from('solutions').select('id, name, catalog_solution_id').eq('project_id', projectId),
      db.from('forms').select('id, name, reference_id').eq('project_id', projectId),
    ]);
    throwIfError(solutions.error, 'Could not read target solutions');
    throwIfError(forms.error, 'Could not read target forms');

    const target = {
      organizationId: input.organizationId,
      projectId,
      solutions: (solutions.data || []) as TargetSolutionRow[],
      forms: (forms.data || []) as TargetFormRow[],
    };
    const plan = planSolutionInstall(bundle, target);
    const result = await applySolutionInstall(this.store(db), plan, bundle, target, input.actorId);

    const { error } = await db.rpc('platform_set_solution_grant', {
      _org_id: input.organizationId,
      _catalog_solution_id: input.catalogSolutionId,
      _catalog_name: bundle.solution.name,
      _installed_solution_id: result.installedSolutionId,
      _project_id: projectId,
      _source: input.source,
      _status: input.status,
      _ends_at: input.endsAt,
      _grace_days: input.graceDays,
      _actor: input.actorId,
      _actor_source: 'console',
      _reason: input.reason,
    });
    if (error) {
      if (isMissingSchemaError(error)) {
        throw new BadRequestException('Solution grants are not set up yet. Apply the solution grants migration.');
      }
      throw new BadRequestException(error.message);
    }
    return { ok: true, ...result };
  }

  async revoke(organizationId: string, catalogSolutionId: string, actorId: string, reason: string) {
    const { error } = await this.db().rpc('platform_remove_solution_grant', {
      _org_id: organizationId,
      _catalog_solution_id: catalogSolutionId,
      _actor: actorId,
      _actor_source: 'console',
      _reason: reason,
    });
    if (error) {
      if (isMissingSchemaError(error)) {
        throw new BadRequestException('Solution grants are not set up yet. Apply the solution grants migration.');
      }
      throw new BadRequestException(error.message);
    }
    return { ok: true };
  }

  private async resolveProjectId(organizationId: string, requested?: string | null): Promise<string> {
    const db = this.db();
    if (requested) {
      const { data, error } = await db
        .from('projects')
        .select('id, organization_id')
        .eq('id', requested)
        .maybeSingle();
      throwIfError(error, 'Could not read the project');
      if (!data || data.organization_id !== organizationId) {
        throw new BadRequestException('Choose a project that belongs to this organisation');
      }
      return data.id;
    }
    const { data, error } = await db
      .from('projects')
      .select('id')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: true })
      .limit(1);
    throwIfError(error, 'Could not read projects');
    const id = data?.[0]?.id as string | undefined;
    if (!id) throw new BadRequestException('This organisation has no project to install the solution into');
    return id;
  }

  private async loadBundle(solutionId: string): Promise<CatalogBundle> {
    const db = this.db();
    const { data: solution, error } = await db.from('solutions').select('*').eq('id', solutionId).maybeSingle();
    throwIfError(error, 'Could not read the solution');
    if (!solution) throw new NotFoundException('Solution not found');

    const links = await this.selectEq(db, 'solution_forms', 'solution_id', solutionId);
    const formIds = (links as { form_id: string }[]).map((link) => link.form_id);
    const forms = formIds.length ? ((await this.selectIn(db, 'forms', 'id', formIds)) as CatalogFormRow[]) : [];
    const fields = formIds.length
      ? ((await this.selectIn(db, 'form_fields', 'form_id', formIds)) as CatalogFieldRow[])
      : [];
    const fieldsByForm = new Map<string, CatalogFieldRow[]>();
    for (const field of fields) {
      const list = fieldsByForm.get(field.form_id) || [];
      list.push(field);
      fieldsByForm.set(field.form_id, list);
    }
    return {
      solution: solution as CatalogSolutionRow,
      forms: forms.map((form) => ({
        form,
        fields: (fieldsByForm.get(form.id) || []).sort(
          (a, b) => Number(a.field_order ?? 0) - Number(b.field_order ?? 0),
        ),
      })),
    };
  }

  private store(db: SupabaseClient): InstallStore {
    return {
      async insertSolution(row) {
        const { data, error } = await db.from('solutions').insert(row).select('id').single();
        throwIfError(error, 'Could not create the installed solution');
        return { id: data.id };
      },
      async insertForm(row) {
        const { data, error } = await db.from('forms').insert(row).select('id').single();
        throwIfError(error, 'Could not copy a form from the catalog solution');
        return { id: data.id };
      },
      async insertField(row) {
        const { data, error } = await db.from('form_fields').insert(row).select('id').single();
        throwIfError(error, 'Could not copy a form field from the catalog solution');
        return { id: data.id };
      },
      async updateFormPages(formId, pages) {
        const { error } = await db.from('forms').update({ pages, updated_at: new Date().toISOString() }).eq('id', formId);
        throwIfError(error, 'Could not remap form pages');
      },
      async upsertSolutionForm(solutionId, formId) {
        const { error } = await db.from('solution_forms').upsert({ solution_id: solutionId, form_id: formId }, { onConflict: 'form_id' });
        throwIfError(error, 'Could not attach a form to the installed solution');
      },
    };
  }

  private async selectIn(client: SupabaseClient, table: string, column: string, values: string[], columns = '*') {
    const rows: unknown[] = [];
    for (let i = 0; i < values.length; i += CHUNK) {
      const { data, error } = await client.from(table).select(columns).in(column, values.slice(i, i + CHUNK));
      throwIfError(error, `Could not read ${table}`);
      rows.push(...(data || []));
    }
    return rows;
  }

  private async selectEq(client: SupabaseClient, table: string, column: string, value: string) {
    const { data, error } = await client.from(table).select('*').eq(column, value);
    throwIfError(error, `Could not read ${table}`);
    return data || [];
  }
}
