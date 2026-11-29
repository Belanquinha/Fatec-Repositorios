export type TipoNotificacao =
  | 'PROJETO_SUBMETIDO'
  | 'PROJETO_REENVIADO'
  | 'PROJETO_APROVADO'
  | 'PROJETO_DEVOLVIDO'
  | 'PROJETO_REJEITADO';

export interface NotificacaoItem {
  id: string;
  tipo: TipoNotificacao;
  titulo: string;
  mensagem: string;
  projetoId: string | null;
  projetoTitulo: string | null;
  lida: boolean;
  criadoEm: string;
  lidaEm: string | null;
}

export interface NotificacoesResumo {
  naoLidas: number;
  itens: NotificacaoItem[];
}
