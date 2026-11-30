export interface NumeroWhatsappStore {
  findNumeroByWhatsappEmisor(waId: string): Promise<string | undefined>;
}
