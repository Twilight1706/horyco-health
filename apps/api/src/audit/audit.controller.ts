import { Controller, Get, Query } from '@nestjs/common';
import { IsOptional, IsString, IsUUID, Matches } from 'class-validator';
import { Role } from '@eatfit/shared';
import { Roles } from '../common/decorators/roles.decorator';
import { ActorContextService } from '../common/cls/actor-context.service';
import { AuditService } from './audit.service';

class AuditQueryDto {
  @IsOptional()
  @Matches(/^\d{1,3}$/)
  limit?: string;

  @IsOptional()
  @IsUUID()
  actorId?: string;

  @IsOptional()
  @IsString()
  action?: string;
}

/** Журнал действий сотрудников (только владелец/менеджер). */
@Controller('admin/audit')
export class AuditController {
  constructor(
    private readonly audit: AuditService,
    private readonly actorCtx: ActorContextService,
  ) {}

  @Get()
  @Roles(Role.Admin)
  list(@Query() q: AuditQueryDto) {
    return this.audit.list(this.actorCtx.getBusinessIdOrThrow(), {
      limit: q.limit ? Number(q.limit) : undefined,
      actorId: q.actorId,
      action: q.action,
    });
  }
}
