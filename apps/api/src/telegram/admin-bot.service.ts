import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClsService } from 'nestjs-cls';
import { Markup, Telegraf, type Context } from 'telegraf';
import type { InlineKeyboardButton } from 'telegraf/types';
import { MemberRole, Role, normalizePhone } from '@eatfit/shared';
import { AppClsStore } from '../common/cls/actor-context';
import { ActorContextService } from '../common/cls/actor-context.service';
import { ClientRepository } from '../clients/clients.repository';
import { ClientsService } from '../clients/clients.service';
import { BusinessesRepository } from '../businesses/businesses.repository';
import { BusinessMembersRepository } from '../businesses/business-members.repository';
import { deriveActorKind } from '../businesses/membership.util';
import { DepositsService } from '../deposits/deposits.service';
import { ExpensesService } from '../expenses/expenses.service';
import { EXPENSE_CATEGORIES, type ExpenseCategory } from '../expenses/entities/expense.entity';
import { ReportsService } from '../reports/reports.service';
import { formatSum } from './tariffs-format';

/** Узбекские псевдонимы категорий для команды /xarajat. */
const CATEGORY_ALIASES: Record<string, ExpenseCategory> = {
  mahsulot: 'ingredients',
  oylik: 'salary',
  ijara: 'rent',
  kommunal: 'utilities',
  transport: 'delivery',
  jihoz: 'equipment',
  reklama: 'marketing',
  boshqa: 'other',
};

/**
 * Отдельный админ-бот (ADMIN_BOT_TOKEN): управление бизнесом прямо из Telegram —
 * одобрение клиентов, пополнение баланса, расходы, статистика и кнопка открытия админ-панели.
 * Работает через long polling; доступ — только владельцы/менеджеры и ADMIN_TELEGRAM_IDS.
 */
@Injectable()
export class AdminBotService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(AdminBotService.name);
  private bot: Telegraf | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly cls: ClsService<AppClsStore>,
    private readonly actorCtx: ActorContextService,
    private readonly clients: ClientRepository,
    private readonly clientsService: ClientsService,
    private readonly businesses: BusinessesRepository,
    private readonly members: BusinessMembersRepository,
    private readonly deposits: DepositsService,
    private readonly expenses: ExpensesService,
    private readonly reports: ReportsService,
  ) {}

  async onModuleInit(): Promise<void> {
    const token = process.env.ADMIN_BOT_TOKEN?.trim();
    if (!token) return;
    try {
      const bot = new Telegraf(token);
      this.register(bot);
      this.bot = bot;
      const panelUrl = this.panelUrl();
      await bot.telegram.setMyCommands([
        { command: 'menu', description: 'Asosiy menyu' },
        { command: 'bugun', description: 'Bugungi statistika' },
        { command: 'oy', description: 'Shu oy statistikasi' },
        { command: 'kutayotganlar', description: 'Tasdiq kutayotgan mijozlar' },
        { command: 'xarajat', description: 'Xarajat qo‘shish' },
        { command: 'balans', description: 'Mijoz balansini to‘ldirish' },
        { command: 'hisobot', description: 'Kunlik hisobot' },
      ]);
      if (panelUrl) {
        await bot.telegram.setChatMenuButton({
          menuButton: { type: 'web_app', text: 'Admin panel', web_app: { url: panelUrl } },
        });
      }
      void bot
        .launch({ dropPendingUpdates: true })
        .catch((e: unknown) => this.logger.error(`Admin bot stopped: ${String(e)}`));
      this.logger.log('Админ-бот запущен (long polling)');
    } catch (e) {
      this.logger.error(`Админ-бот не запущен: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  onApplicationShutdown(signal?: string): void {
    this.bot?.stop(signal);
  }

  private panelUrl(): string | null {
    const base = (process.env.PUBLIC_URL ?? process.env.WEB_APP_URL ?? '').replace(/\/+$/, '');
    return base.startsWith('https://') ? `${base}/b/` : null;
  }

  // ───────── регистрация обработчиков ─────────

  private register(bot: Telegraf): void {
    bot.start((ctx) => this.guard(ctx, () => this.showMenu(ctx)));
    bot.command('menu', (ctx) => this.guard(ctx, () => this.showMenu(ctx)));
    bot.command('bugun', (ctx) => this.guard(ctx, () => this.sendStats(ctx, 'today')));
    bot.command('oy', (ctx) => this.guard(ctx, () => this.sendStats(ctx, 'month')));
    bot.command('kutayotganlar', (ctx) => this.guard(ctx, () => this.sendPending(ctx)));
    bot.command('hisobot', (ctx) => this.guard(ctx, () => this.sendDailyReport(ctx)));
    bot.command('xarajat', (ctx) => this.guard(ctx, () => this.addExpense(ctx)));
    bot.command('balans', (ctx) => this.guard(ctx, () => this.topUp(ctx)));

    bot.action('a:today', (ctx) => this.guardCb(ctx, () => this.sendStats(ctx, 'today')));
    bot.action('a:month', (ctx) => this.guardCb(ctx, () => this.sendStats(ctx, 'month')));
    bot.action('a:pending', (ctx) => this.guardCb(ctx, () => this.sendPending(ctx)));
    bot.action('a:report', (ctx) => this.guardCb(ctx, () => this.sendDailyReport(ctx)));
    bot.action('a:exp', (ctx) => this.guardCb(ctx, () => this.reply(ctx, this.expenseHelp())));
    bot.action('a:dep', (ctx) =>
      this.guardCb(ctx, () =>
        this.reply(ctx, 'Balansni to‘ldirish:\n/balans +998901234567 100000'),
      ),
    );
    bot.action(/^ok:(.+)$/, (ctx) =>
      this.guardCb(ctx, () => this.approve(ctx, (ctx.match as RegExpMatchArray)[1])),
    );
    bot.action(/^no:(.+)$/, (ctx) =>
      this.guardCb(ctx, () => this.reject(ctx, (ctx.match as RegExpMatchArray)[1])),
    );
    bot.catch((err) => this.logger.warn(`admin bot error: ${String(err)}`));
  }

  // ───────── доступ ─────────

  /** Проверка прав + запуск обработчика в контексте администратора. */
  private async guard(ctx: Context, fn: () => Promise<unknown>): Promise<void> {
    const from = ctx.from;
    if (!from) return;
    const telegramId = String(from.id);
    try {
      const access = await this.resolveAdmin(telegramId);
      if (!access) {
        await ctx.reply(
          '⛔ Ruxsat yo‘q. Avval asosiy botda /start bosing va administrator sifatida qo‘shilganingizga ishonch hosil qiling.',
        );
        return;
      }
      await this.cls.run(async () => {
        this.actorCtx.set(access);
        await fn();
      });
    } catch (e) {
      this.logger.warn(`admin cmd failed: ${e instanceof Error ? e.message : String(e)}`);
      await ctx.reply(`⚠️ Xatolik: ${e instanceof Error ? e.message : 'noma‘lum'}`).catch(() => undefined);
    }
  }

  private async guardCb(ctx: Context, fn: () => Promise<unknown>): Promise<void> {
    await ctx.answerCbQuery().catch(() => undefined);
    await this.guard(ctx, fn);
  }

  private async resolveAdmin(telegramId: string) {
    const business = await this.businesses.findFirstActive();
    if (!business) return null;
    const client = await this.clients.findByTelegramId(telegramId);
    if (!client) return null;
    const membership = await this.members.findActive(business.id, client.id);
    const configured = (this.config.get<string[]>('telegram.adminIds') ?? []).includes(telegramId);
    const isStaffAdmin =
      membership && (membership.role === MemberRole.Owner || membership.role === MemberRole.Manager);
    if (!client.isPlatformAdmin && !isStaffAdmin && !configured) return null;
    return {
      userId: client.id,
      telegramId,
      role: Role.Admin,
      businessId: business.id,
      kind: deriveActorKind(membership, client),
      source: 'bot' as const,
    };
  }

  // ───────── действия ─────────

  private reply(ctx: Context, text: string, extra?: object) {
    return ctx.reply(text, { link_preview_options: { is_disabled: true }, ...extra });
  }

  private async showMenu(ctx: Context): Promise<void> {
    const rows: InlineKeyboardButton[][] = [
      [Markup.button.callback('📊 Bugun', 'a:today'), Markup.button.callback('📈 Shu oy', 'a:month')],
      [Markup.button.callback('🆕 Kutayotgan mijozlar', 'a:pending')],
      [Markup.button.callback('💸 Xarajat qo‘shish', 'a:exp'), Markup.button.callback('💳 Balans', 'a:dep')],
      [Markup.button.callback('🧾 Kunlik hisobot', 'a:report')],
    ];
    const url = this.panelUrl();
    if (url) rows.push([Markup.button.webApp('🌐 Admin panelni ochish', url)]);
    await this.reply(ctx, '👋 Admin bot. Nima qilamiz?', Markup.inlineKeyboard(rows));
  }

  private async sendStats(ctx: Context, period: 'today' | 'month'): Promise<void> {
    const today = await this.expenses.localToday();
    const from = period === 'today' ? today : `${today.slice(0, 8)}01`;
    const s = await this.expenses.stats(from, today);
    const profit = Number(s.profit);
    const text = [
      `📊 ${period === 'today' ? 'Bugun' : 'Shu oy'} (${s.from}${s.from !== s.to ? ` — ${s.to}` : ''})`,
      `💰 Daromad: ${formatSum(s.revenue)} so‘m`,
      `💸 Xarajat: ${formatSum(s.expensesTotal)} so‘m`,
      `👷 Oyliklar: ${formatSum(s.salaryTotal)} so‘m`,
      `${profit >= 0 ? '📈 Foyda' : '📉 Zarar'}: ${formatSum(s.profit)} so‘m`,
      `🍽 Sotildi: ${s.itemsSold} dona · Buyurtma: ${s.ordersDone}`,
      `⚠️ Mijozlar qarzi: ${formatSum(s.clientDebt)} so‘m`,
    ].join('\n');
    await this.reply(ctx, text);
  }

  private async sendDailyReport(ctx: Context): Promise<void> {
    const businessId = this.actorCtx.getBusinessIdOrThrow();
    const text = await this.reports.buildDailyReportText(businessId);
    await ctx.reply(text, { parse_mode: 'HTML' });
  }

  private async sendPending(ctx: Context): Promise<void> {
    const list = (await this.clientsService.search()).filter((c) => c.status === 'pending');
    if (list.length === 0) {
      await this.reply(ctx, '✅ Tasdiq kutayotgan mijozlar yo‘q.');
      return;
    }
    for (const c of list.slice(0, 20)) {
      await this.reply(
        ctx,
        `🆕 ${c.name}\n📞 ${c.phone ?? '—'}\n📍 ${c.address ?? '—'}`,
        Markup.inlineKeyboard([
          [Markup.button.callback('✅ Tasdiqlash', `ok:${c.id}`), Markup.button.callback('🗑 Rad etish', `no:${c.id}`)],
        ]),
      );
    }
  }

  private async approve(ctx: Context, id: string): Promise<void> {
    const c = await this.clientsService.approve(id);
    await this.reply(ctx, `✅ ${c.name} tasdiqlandi.`);
  }

  private async reject(ctx: Context, id: string): Promise<void> {
    await this.clientsService.deleteClient(id);
    await this.reply(ctx, '🗑 Mijoz o‘chirildi.');
  }

  private expenseHelp(): string {
    return [
      'Xarajat qo‘shish:',
      '/xarajat <kategoriya> <summa> [izoh]',
      'Masalan: /xarajat mahsulot 150000 go‘sht',
      `Kategoriyalar: ${Object.keys(CATEGORY_ALIASES).join(', ')}`,
    ].join('\n');
  }

  private async addExpense(ctx: Context): Promise<void> {
    const text = 'text' in (ctx.message ?? {}) ? (ctx.message as { text: string }).text : '';
    const [, catRaw, amountRaw, ...noteParts] = text.trim().split(/\s+/);
    const rawCat = (catRaw ?? '').toLowerCase();
    const category: ExpenseCategory | undefined =
      CATEGORY_ALIASES[rawCat] ??
      ((EXPENSE_CATEGORIES as readonly string[]).includes(rawCat) ? (rawCat as ExpenseCategory) : undefined);
    const amount = Number((amountRaw ?? '').replace(/[^\d.]/g, ''));
    if (!category || !amount || amount <= 0) {
      await this.reply(ctx, this.expenseHelp());
      return;
    }
    await this.expenses.create({ category, amount, note: noteParts.join(' ') || undefined });
    await this.reply(ctx, `✅ Xarajat saqlandi: ${formatSum(amount)} so‘m (${catRaw}).`);
  }

  private async topUp(ctx: Context): Promise<void> {
    const text = 'text' in (ctx.message ?? {}) ? (ctx.message as { text: string }).text : '';
    const [, phoneRaw, amountRaw] = text.trim().split(/\s+/);
    const amount = Number((amountRaw ?? '').replace(/[^\d.]/g, ''));
    if (!phoneRaw || !amount || amount <= 0) {
      await this.reply(ctx, 'Balansni to‘ldirish:\n/balans +998901234567 100000');
      return;
    }
    const client = await this.clients.findByPhone(normalizePhone(phoneRaw));
    if (!client) {
      await this.reply(ctx, '❌ Bu raqamli mijoz topilmadi.');
      return;
    }
    const res = await this.deposits.adminDeposit({ clientId: client.id, amount });
    await this.reply(
      ctx,
      `✅ ${client.name}: +${formatSum(amount)} so‘m. Yangi balans: ${formatSum(res.balance)} so‘m.`,
    );
  }
}
