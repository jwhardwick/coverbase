export type Found = { id: string; date: string; from: string; subject: string };
export type Lookup = {
  search(query: string): Promise<{ total: number; mails: Found[] }>;
  read(
    id: string,
    whole?: boolean,
  ): Promise<(Found & { text: string; at: number }) | null>;
};
