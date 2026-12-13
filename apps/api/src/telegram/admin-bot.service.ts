import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClsService } from 'nestjs-cls';
import { Markup, Telegraf, type Context } from 'telegraf';
import type { InlineKeyboardButton } from 'telegraf/types';
import { MemberRole, PaymentMethod, Role, normalizePhone } from '@eatfit/shared';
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
import { MenuService } from '../menu/menu.service';
import { OrdersService } from '../orders/orders.service';
import { formatSum } from './tariffs-format';

interface OrderDraft {
  step: 'search' | 'items';
  clientId?: string;
  clientName?: string;
  lines: Map<string, number>;
  last?: string;
}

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
  /** Черновики заказов по Telegram id админа (в памяти: живут, пока работает сервер). */
  private readonly drafts = new Map<string, OrderDraft>();
  /** Ожидание нового значения поля клиента (имя/телефон/адрес) от конкретного админа. */
  private readonly edits = new Map<string, { clientId: string; field: 'name' | 'phone' | 'address' }>();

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
    private readonly menu: MenuService,
    private readonly orders: OrdersService,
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
        { command: 'mijozlar', description: 'Mijozlar ro‘yxati' },
        { command: 'buyurtma', description: 'Yangi buyurtma yaratish' },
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

    bot.command('mijozlar', (ctx) => this.guard(ctx, () => this.sendCustomers(ctx)));
    bot.command('buyurtma', (ctx) => this.guard(ctx, () => this.startOrder(ctx)));
    bot.action('a:customers', (ctx) => this.guardCb(ctx, () => this.sendCustomers(ctx)));
    bot.action('a:order', (ctx) => this.guardCb(ctx, () => this.startOrder(ctx)));
    bot.action(/^cl:(.+)$/, (ctx) =>
      this.guardCb(ctx, () => this.showCustomer(ctx, (ctx.match as RegExpMatchArray)[1])),
    );
    bot.action(/^hist:(.+)$/, (ctx) =>
      this.guardCb(ctx, () => this.showHistory(ctx, (ctx.match as RegExpMatchArray)[1])),
    );
    bot.action(/^ord:(.+)$/, (ctx) =>
      this.guardCb(ctx, () => this.beginDraft(ctx, (ctx.match as RegExpMatchArray)[1])),
    );
    bot.action(/^p:(.+)$/, (ctx) =>
      this.guardCb(ctx, () => this.addProduct(ctx, (ctx.match as RegExpMatchArray)[1])),
    );
    bot.action('d:undo', (ctx) => this.guardCb(ctx, () => this.undoProduct(ctx)));
    bot.action('d:ok', (ctx) => this.guardCb(ctx, () => this.confirmOrder(ctx)));
    bot.action('d:no', (ctx) =>
      this.guardCb(ctx, async () => {
        this.drafts.delete(String(ctx.from?.id));
        await this.reply(ctx, '❌ Buyurtma bekor qilindi.');
      }),
    );
    bot.action(/^ed:(name|phone|address):(.+)$/, (ctx) =>
      this.guardCb(ctx, async () => {
        const m = ctx.match as RegExpMatchArray;
        this.edits.set(String(ctx.from?.id), { clientId: m[2], field: m[1] as 'name' | 'phone' | 'address' });
        const what = { name: 'yangi ism', phone: 'yangi telefon', address: 'yangi manzil' }[m[1] as 'name'];
        await this.reply(ctx, `✏️ ${what}ni yozing (bekor qilish: /menu):`);
      }),
    );
    bot.on('text', (ctx, next) => {
      const key = String(ctx.from?.id);
      const pending = this.edits.get(key);
      if (pending && !ctx.message.text.startsWith('/')) {
        return this.guard(ctx, () => this.applyEdit(ctx, pending, ctx.message.text));
      }
      if (ctx.message.text.startsWith('/')) this.edits.delete(key);
      const d = this.drafts.get(String(ctx.from?.id));
      if (d?.step === 'search' && !ctx.message.text.startsWith('/')) {
        return this.guard(ctx, () => this.searchForOrder(ctx, ctx.message.text));
      }
      return next();
    });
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
      [Markup.button.callback('🛒 Yangi buyurtma', 'a:order'), Markup.button.callback('👥 Mijozlar', 'a:customers')],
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

  // ───────── список клиентов ─────────

  private async sendCustomers(ctx: Context): Promise<void> {
    const text = 'text' in (ctx.message ?? {}) ? (ctx.message as { text: string }).text : '';
    const term = text.replace(/^\/mijozlar(@\w+)?/i, '').trim() || undefined;
    const list = (await this.clientsService.search(term)).filter((c) => c.status !== 'pending');
    if (list.length === 0) {
      await this.reply(ctx, 'Mijoz topilmadi. Qidirish: /mijozlar ism yoki telefon');
      return;
    }
    const rows = list
      .slice(0, 15)
      .map((c) => [
        Markup.button.callback(`${c.name} · ${formatSum(c.balance)} so‘m`, `cl:${c.id}`),
      ]);
    const more = list.length > 15 ? `\n(${list.length} tadan 15 tasi ko‘rsatildi — qidiring: /mijozlar ism)` : '';
    await this.reply(ctx, `👥 Mijozlar (${list.length})${more}`, Markup.inlineKeyboard(rows));
  }

  private async showCustomer(ctx: Context, id: string): Promise<void> {
    const c = await this.clientsService.getByIdAdmin(id);
    const lines = [
      `👤 ${c.name}`,
      `📞 ${c.phone ?? '—'}`,
      `📍 ${c.address ?? '—'}`,
      `💰 Balans: ${formatSum(c.balance)} so‘m`,
      `📦 Buyurtmalar: ${'ordersCount' in c ? (c as { ordersCount: number }).ordersCount : 0}`,
    ];
    await this.reply(
      ctx,
      lines.join('\n'),
      Markup.inlineKeyboard([
        [Markup.button.callback('🛒 Buyurtma yaratish', `ord:${id}`)],
        [Markup.button.callback('📜 Tarix', `hist:${id}`)],
        [
          Markup.button.callback('✏️ Ism', `ed:name:${id}`),
          Markup.button.callback('✏️ Telefon', `ed:phone:${id}`),
          Markup.button.callback('✏️ Manzil', `ed:address:${id}`),
        ],
      ]),
    );
  }

  private async applyEdit(
    ctx: Context,
    pending: { clientId: string; field: 'name' | 'phone' | 'address' },
    value: string,
  ): Promise<void> {
    this.edits.delete(String(ctx.from?.id));
    const c = await this.clientsService.updateAdmin(pending.clientId, { [pending.field]: value.trim() });
    await this.reply(ctx, `✅ Saqlandi: ${c.name} · ${c.phone ?? '—'} · ${c.address ?? '—'}`);
  }

  private async showHistory(ctx: Context, id: string): Promise<void> {
    const rows = (await this.clientsService.historyForAdmin(id)).slice(0, 12);
    if (rows.length === 0) {
      await this.reply(ctx, 'Tarix bo‘sh.');
      return;
    }
    const label: Record<string, string> = {
      deposit: 'To‘ldirish',
      order_charge: 'Xarid',
      order_refund: 'Qaytarish',
      admin_debit: 'Yechib olish',
    };
    const text = rows
      .map((r) => {
        const d = new Date(r.createdAt);
        const date = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        const n = Number(r.amount);
        return `${date} · ${label[r.type] ?? r.type}${r.orderNumber ? ` #${r.orderNumber}` : ''}: ${n >= 0 ? '+' : '−'}${formatSum(Math.abs(n))}`;
      })
      .join('\n');
    await this.reply(ctx, `📜 So‘nggi operatsiyalar\n${text}`);
  }

  // ───────── создание заказа ─────────

  private async startOrder(ctx: Context): Promise<void> {
    this.drafts.set(String(ctx.from?.id), { step: 'search', lines: new Map() });
    const recent = (await this.clientsService.search()).filter((c) => c.status === 'active').slice(0, 8);
    const rows = recent.map((c) => [Markup.button.callback(`${c.name} · ${formatSum(c.balance)}`, `ord:${c.id}`)]);
    await this.reply(
      ctx,
      '🛒 Yangi buyurtma. Mijozni tanlang yoki ism/telefon yozing:',
      rows.length ? Markup.inlineKeyboard(rows) : undefined,
    );
  }

  private async searchForOrder(ctx: Context, term: string): Promise<void> {
    const list = (await this.clientsService.search(term.trim())).filter((c) => c.status === 'active');
    if (list.length === 0) {
      await this.reply(ctx, 'Topilmadi. Boshqa ism yoki telefon yozing.');
      return;
    }
    const rows = list.slice(0, 10).map((c) => [Markup.button.callback(`${c.name} · ${c.phone ?? ''}`, `ord:${c.id}`)]);
    await this.reply(ctx, 'Mijozni tanlang:', Markup.inlineKeyboard(rows));
  }

  private async beginDraft(ctx: Context, clientId: string): Promise<void> {
    const c = await this.clientsService.getByIdAdmin(clientId);
    this.drafts.set(String(ctx.from?.id), { step: 'items', clientId, clientName: c.name, lines: new Map() });
    await this.renderDraft(ctx, true);
  }

  private async products() {
    const all = (await this.menu.listAll()).filter((m) => m.isActive && m.saleGroup);
    const order = { tariff: 0, item: 1, delivery: 2 } as const;
    return all.sort((a, b) => order[a.saleGroup!] - order[b.saleGroup!]);
  }

  private async renderDraft(ctx: Context, fresh = false): Promise<void> {
    const d = this.drafts.get(String(ctx.from?.id));
    if (!d || !d.clientId) {
      await this.reply(ctx, 'Buyurtma topilmadi. /buyurtma ni bosing.');
      return;
    }
    const products = await this.products();
    let total = 0;
    const basket: string[] = [];
    for (const [id, qty] of d.lines) {
      const p = products.find((x) => x.id === id);
      if (!p) continue;
      const sum = Number(p.price) * qty;
      total += sum;
      basket.push(`• ${p.nameUz} × ${qty} = ${formatSum(sum)}`);
    }
    const text = [
      `🛒 Buyurtma: ${d.clientName}`,
      basket.length ? basket.join('\n') : 'Savat bo‘sh. Mahsulotni bosing:',
      `\n💰 Jami: ${formatSum(total)} so‘m`,
    ].join('\n');
    const rows: InlineKeyboardButton[][] = [];
    for (let i = 0; i < products.length; i += 2) {
      rows.push(
        products
          .slice(i, i + 2)
          .map((p) => Markup.button.callback(`${p.nameUz} (${formatSum(p.price)})`, `p:${p.id}`)),
      );
    }
    rows.push([
      Markup.button.callback('↩️ Oxirgisini olib tashlash', 'd:undo'),
    ]);
    rows.push([
      Markup.button.callback(`✅ Tasdiqlash (${formatSum(total)})`, 'd:ok'),
      Markup.button.callback('❌ Bekor', 'd:no'),
    ]);
    const kb = Markup.inlineKeyboard(rows);
    if (fresh) {
      await ctx.reply(text, kb);
    } else {
      await ctx.editMessageText(text, kb).catch(() => undefined);
    }
  }

  private async addProduct(ctx: Context, menuItemId: string): Promise<void> {
    const d = this.drafts.get(String(ctx.from?.id));
    if (!d?.clientId) return;
    d.lines.set(menuItemId, (d.lines.get(menuItemId) ?? 0) + 1);
    d.last = menuItemId;
    await this.renderDraft(ctx);
  }

  private async undoProduct(ctx: Context): Promise<void> {
    const d = this.drafts.get(String(ctx.from?.id));
    if (!d?.last) return;
    const q = (d.lines.get(d.last) ?? 0) - 1;
    if (q <= 0) d.lines.delete(d.last);
    else d.lines.set(d.last, q);
    await this.renderDraft(ctx);
  }

  private async confirmOrder(ctx: Context): Promise<void> {
    const key = String(ctx.from?.id);
    const d = this.drafts.get(key);
    if (!d?.clientId || d.lines.size === 0) {
      await this.reply(ctx, 'Savat bo‘sh.');
      return;
    }
    const lines = [...d.lines.entries()].map(([menuItemId, quantity]) => ({
      kind: 'dish' as const,
      menuItemId,
      modifierIds: [],
      quantity,
    }));
    const res = await this.orders.createAdminOrders({
      clientIds: [d.clientId],
      lines,
      paymentMethod: PaymentMethod.Balance,
    });
    this.drafts.delete(key);
    if (res.failed.length) {
      await this.reply(ctx, `⚠️ Buyurtma yaratilmadi: ${res.failed[0].reason}`);
      return;
    }
    const o = res.created[0] as { number: number; total: string };
    await this.reply(
      ctx,
      `✅ Buyurtma #${o.number} yaratildi (${d.clientName}): ${formatSum(o.total)} so‘m. Yaratdi: siz.`,
    );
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
