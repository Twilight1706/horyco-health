import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { BusinessCustomerStatus, Role } from '@eatfit/shared';
import { IS_PUBLIC_KEY } from '../../common/decorators/public.decorator';
import { ALLOW_PENDING_KEY } from '../../common/decorators/allow-pending.decorator';
import { ActorContextService } from '../../common/cls/actor-context.service';
import { BusinessCustomersRepository } from '../../businesses/business-customers.repository';

/**
 * Клиент без одобрения админа (pending) или заблокированный не может пользоваться API.
 * Сотрудники и платформенные админы (роль ≠ client) не проверяются.
 * Выполняется после JwtAuthGuard (actor уже в CLS).
 */
@Injectable()
export class CustomerStatusGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly actorCtx: ActorContextService,
    private readonly customers: BusinessCustomersRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;

    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;
    if (this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_KEY, targets)) return true;

    const actor = this.actorCtx.get();
    if (!actor || actor.role !== Role.Client) return true;

    const wallet = await this.customers.find(actor.businessId, actor.userId);
    if (!wallet || wallet.status === BusinessCustomerStatus.Active) return true;

    if (wallet.status === BusinessCustomerStatus.Pending) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'ACCOUNT_PENDING',
        message: 'Ваша заявка ожидает одобрения администратора / Arizangiz administrator tasdig‘ini kutmoqda',
      });
    }
    throw new ForbiddenException({
      statusCode: 403,
      code: 'ACCOUNT_BLOCKED',
      message: 'Доступ закрыт администратором / Kirish administrator tomonidan yopilgan',
    });
  }
}
