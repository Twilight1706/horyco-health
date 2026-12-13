import { Injectable } from '@nestjs/common';
import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { ActorContextService } from '../common/cls/actor-context.service';

export interface AuditInput {
  action: string;
  entityType?: string;
  entityId?: string | null;
  summary: string;
  details?: Record<string, unknown>;
}

export interface AuditRow {
  id: string;
  createdAt: Date;
  actorId: string | null;
  actorName: string | null;
  actorRole: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  summary: string;
}

/** Журнал действий: кто (админ/повар/курьер), что и когда сделал. */
@Injectable()
export class AuditService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly actorCtx: ActorContextService,
  ) {}

  /** Имя и id текущего пользователя (для «кто создал заказ»). */
  async currentActor(): Promise<{ id: string; name: string | null; role: string } | null> {
    const actor = this.actorCtx.get();
    if (!actor) return null;
    const rows: Array<{ name: string | null }> = await this.txHost.tx.query(
      `SELECT name FROM clients WHERE id = $1`,
      [actor.userId],
    );
    return { id: actor.userId, name: rows[0]?.name ?? null, role: String(actor.role) };
  }

  /** Записать действие текущего пользователя. */
  async log(input: AuditInput): Promise<void> {
    const actor = await this.currentActor();
    const businessId = this.actorCtx.get()?.businessId;
    if (!actor || !businessId) return;
    await this.txHost.tx.query(
      `INSERT INTO audit_log
         (business_id, actor_id, actor_name, actor_role, action, entity_type, entity_id, summary, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        businessId,
        actor.id,
        actor.name,
        actor.role,
        input.action,
        input.entityType ?? null,
        input.entityId ?? null,
        input.summary.slice(0, 500),
        input.details ? JSON.stringify(input.details) : null,
      ],
    );
  }

  async list(
    businessId: string,
    opts: { limit?: number; actorId?: string; action?: string },
  ): Promise<AuditRow[]> {
    const limit = Math.min(Math.max(opts.limit ?? 200, 1), 500);
    const params: unknown[] = [businessId];
    let where = 'business_id = $1';
    if (opts.actorId) {
      params.push(opts.actorId);
      where += ` AND actor_id = $${params.length}`;
    }
    if (opts.action) {
      params.push(`${opts.action}%`);
      where += ` AND action LIKE $${params.length}`;
    }
    params.push(limit);
    const rows: Array<Record<string, unknown>> = await this.txHost.tx.query(
      `SELECT id, created_at, actor_id, actor_name, actor_role, action, entity_type, entity_id, summary
       FROM audit_log WHERE ${where} ORDER BY created_at DESC LIMIT $${params.length}`,
      params,
    );
    return rows.map((r) => ({
      id: r.id as string,
      createdAt: r.created_at as Date,
      actorId: (r.actor_id as string) ?? null,
      actorName: (r.actor_name as string) ?? null,
      actorRole: (r.actor_role as string) ?? null,
      action: r.action as string,
      entityType: (r.entity_type as string) ?? null,
      entityId: (r.entity_id as string) ?? null,
      summary: r.summary as string,
    }));
  }
}
