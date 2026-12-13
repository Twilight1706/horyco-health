/** Минимальный набор полей клиента, нужный для переноса данных приглашения. */
export interface InviteIdentity {
  name: string;
  phone: string | null;
  telegramId?: string | null;
  passwordHash?: string | null;
}

/**
 * Приглашая сотрудника, админ вводит имя и телефон — для них создаётся «заготовка» клиента
 * (без Telegram и пароля). Когда человек принимает приглашение со своего Telegram-аккаунта,
 * имя и телефон переносятся на настоящий аккаунт, а у заготовки телефон освобождается —
 * иначе сотрудник не смог бы указать этот номер в профиле и войти в админ-панель по телефону.
 * Возвращает true, если перенос выполнен.
 */
export function transferInviteIdentity(stub: InviteIdentity, real: InviteIdentity): boolean {
  if (stub === real || stub.telegramId || stub.passwordHash) return false;
  const phone = stub.phone;
  stub.phone = null;
  if (phone && !real.phone) real.phone = phone;
  if (stub.name?.trim()) real.name = stub.name.trim();
  return true;
}
