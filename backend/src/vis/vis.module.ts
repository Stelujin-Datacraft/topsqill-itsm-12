import { Module } from '@nestjs/common';
import { VisController } from './integrations/vis.controller';
import { VisMocksController } from './mocks/vis-mocks.controller';
import { VisEnvController } from './mocks/vis-env.controller';
import { VisEventsController } from './events/vis-events.controller';
import { VisEnterpriseController } from './enterprise/vis-enterprise.controller';
import { VisService } from './integrations/vis.service';
import { VisEnterpriseService } from './enterprise/vis-enterprise.service';
import { CatalogueController } from './catalogue/catalogue.controller';
import { CatalogueService } from './catalogue/catalogue.service';
import { MidController } from './mid/mid.controller';
import { MidService } from './mid/mid.service';
import { VisAccessGuard } from './security/vis-caller';
import { VisBootstrapService } from './store/vis-bootstrap.service';

@Module({
  controllers: [
    VisController,
    CatalogueController,
    MidController,
    VisMocksController,
    VisEnvController,
    VisEventsController,
    VisEnterpriseController,
  ],
  providers: [VisService, CatalogueService, MidService, VisEnterpriseService, VisBootstrapService, VisAccessGuard],
  exports: [VisService, VisEnterpriseService],
})
export class VisModule {}
