import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { RegulatoryFormsBootstrap } from '../regulatory/regulatory-forms.bootstrap';
import { GrcFoundationBootstrap } from './grc-foundation.bootstrap';
import { SupabaseService } from '../supabase/supabase.service';
import { provisionEntityManagementIfMissing } from './entity-management.provision';

/**
 * Creates the Entity Management solution in each project after the asset foundation.
 * A failure is logged and does not stop the API.
 */
@Injectable()
export class EntityManagementBootstrap implements OnModuleInit {
  private readonly logger = new Logger(EntityManagementBootstrap.name);

  constructor(
    _regulatoryForms: RegulatoryFormsBootstrap,
    _foundation: GrcFoundationBootstrap,
    private readonly supabase: SupabaseService,
  ) {}

  async onModuleInit(): Promise<void> {
    // Library seeding can take longer than the deploy health check.
    // Start it without holding API listen, and keep failures off the boot path.
    void this.provisionProjects();
  }

  private async provisionProjects(): Promise<void> {
    try {
      const client = this.supabase.getServiceClient();
      const { data, error } = await client.from('projects').select('id, organization_id, created_by');
      if (error) throw new Error(error.message);
      let created = 0;
      const errors: string[] = [];
      for (const project of data || []) {
        if (!project.organization_id || !project.created_by) continue;
        try {
          const result = await provisionEntityManagementIfMissing(client, {
            organizationId: project.organization_id,
            projectId: project.id,
            createdBy: project.created_by,
          });
          created += result.createdReferenceIds.length;
        } catch (projectError) {
          errors.push(`${project.id}: ${projectError instanceof Error ? projectError.message : String(projectError)}`);
        }
      }
      if (errors.length > 0) {
        this.logger.error(`Entity Management was not fully created. ${errors.join(' | ')}`);
        return;
      }
      this.logger.log(`Entity Management is in the app database (new forms ${created}).`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Entity Management was not written to the app database: ${message}`);
    }
  }
}
