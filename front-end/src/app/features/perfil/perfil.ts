import {
  Component,
  OnInit,
  OnDestroy,
  ViewChild,
  ElementRef,
  HostListener,
  computed,
  inject,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { AuthService } from '../../core/auth/auth.service';
import { UsuarioLogado } from '../../core/auth/models/usuario-logado';
import { ProjetoService } from '../../core/services/projeto.service';
import {
  InstituicaoOption,
  MotivoRemocao,
  ProjetoRemovidoModel,
  ProjetoResponseModel,
} from '../../core/models/projeto.model';
import { mensagemErroAmigavel } from '../../core/utils/erro-http';
import { environment } from '../../../environments/environment';

/**
 * Tela de Perfil (layout do mock "LuePad" · cor de ação #D32F2F).
 *
 * Aluno e professor compartilham o mesmo layout: identidade + abas + grade de
 * cards. A aba "Seus Projetos" lista o que o próprio usuário submeteu e já está
 * aprovado (`GET /projetos/meus` fatiado no cliente). A aba "Pendentes" muda de
 * significado por papel: para o aluno, os projetos enviados que ainda estão em
 * análise; para o professor, a fila aguardando a sua aprovação
 * (`GET /projetos/pendentes`). A aba "Recusados" é visual por enquanto.
 *
 * O fatiamento por estado é feito no cliente porque `/projetos/meus` devolve
 * todos os estados de uma vez; o backend continua sendo a autoridade nas
 * aprovações/rejeições.
 */

type AbaPerfil = 'publicados' | 'pendentes' | 'removidos';

/** Estados que, para o aluno, significam "enviado e ainda não avaliado" (fase 2a). */
const ESTADOS_EM_ANALISE: readonly ProjetoResponseModel['estado'][] = [
  'AGUARDANDO_APROVACAO',
  'REENVIADO',
];

/** Devolvido pelo professor: o autor precisa editar e reenviar. */
const ESTADOS_DEVOLVIDOS: readonly ProjetoResponseModel['estado'][] = [
  'ALTERACOES_SOLICITADAS',
];

/** Linha da aba "Pendentes" do aluno: separador de grupo ou card de projeto. */
type ItemAbaPendente =
  | { tipo: 'cabecalho'; id: string; rotulo: string }
  | { tipo: 'projeto'; projeto: ProjetoResponseModel };

@Component({
  selector: 'app-perfil',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './perfil.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './perfil.css',
})
export class Perfil implements OnInit, OnDestroy {
  private authService = inject(AuthService);
  private projetoService = inject(ProjetoService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);

  usuario = signal<UsuarioLogado | null>(null);
  carregando = signal(true);
  erroContexto = signal<string | null>(null);
  /** Aviso de ação ainda não implementada ("Em breve"), some sozinho. */
  avisoGeral = signal<string | null>(null);

  // --- Abas / grade ---
  abaAtiva = signal<AbaPerfil>('publicados');
  /** Signal (não campo solto): o computed da busca precisa ser invalidado. */
  buscaPerfil = signal('');
  meusProjetos = signal<ProjetoResponseModel[]>([]);
  carregandoMeus = signal(false);
  erroMeus = signal<string | null>(null);

  isAluno = computed(() => this.usuario()?.role === 'ALUNO');
  isProfessor = computed(() => this.usuario()?.role === 'PROFESSOR');

  // --- Aba "Instituições (0–4)" do professor (Frame B) ---
  readonly LIMITE_VINCULOS = 4;
  // Teto de linhas do popup: acima disso o modal cresce além da viewport e a
  // tela quebra. O anúncio (aria-live) continua com o total real de matches.
  readonly LIMITE_SUGESTOES = 3;

  /** Vínculos persistidos (espelho do servidor). */
  vinculos = signal<InstituicaoOption[]>([]);
  /** Seleção local de trabalho — só o Save chama o servidor. */
  selecao = signal<InstituicaoOption[]>([]);
  catalogo = signal<InstituicaoOption[]>([]);

  buscaVinculo = '';
  sugestoesVinculo: InstituicaoOption[] = [];
  totalEncontradas = 0;
  mostrarDropdownVinculo = signal(false);
  destaqueVinculo = -1;

  carregandoVinculos = signal(false);
  erroVinculos = signal<string | null>(null);
  salvandoVinculos = signal(false);
  erroSalvarVinculos = signal<string | null>(null);
  sucessoVinculos = signal<string | null>(null);
  /** Recusa inline da 5ª (AD-4): cinza neutro + aria-live, sem modal. */
  tetoRecusado = signal(false);
  logosComErro = new Set<string>();

  /** Modal "Mudar instituições": a edição dos vínculos sai do fim da página. */
  modalVinculosAberto = signal(false);
  @ViewChild('modalVinculos') modalVinculos!: ElementRef<HTMLElement>;
  /** Modal de exclusão: confirmação destrutiva antes do DELETE. */
  @ViewChild('modalExclusao') modalExclusao!: ElementRef<HTMLElement>;
  /** Modal "Editar perfil" (nome, foto e descrição). */
  modalEditarPerfilAberto = signal(false);
  @ViewChild('modalEditarPerfil') modalEditarPerfil!: ElementRef<HTMLElement>;
  @ViewChild('inputFotoPerfil') inputFotoPerfil?: ElementRef<HTMLInputElement>;
  editarNome = signal('');
  editarDescricao = signal('');
  editarFotoUrl = signal<string | null>(null);
  enviandoFotoPerfil = signal(false);
  salvandoPerfil = signal(false);
  erroEditarPerfil = signal<string | null>(null);
  sucessoPerfil = signal<string | null>(null);
  readonly LIMITE_NOME = 50;
  readonly LIMITE_DESCRICAO = 250;
  readonly TAMANHO_MAX_FOTO_BYTES = 10 * 1024 * 1024;
  private readonly TIPOS_FOTO_PERMITIDOS = new Set([
    'image/png',
    'image/jpeg',
    'image/jpg',
    'image/webp',
  ]);
  /** Foco a restaurar ao fechar o modal (o Tab volta para o botão). */
  private ultimoFocoAntesDoModal: HTMLElement | null = null;
  /** `overflow` do body antes da trava — restaurado ao fechar (não zerado). */
  private overflowAnteriorDoBodyModal: string | null = null;

  // --- Pendentes para aprovação (professor responsável indicado) ---
  pendentes = signal<ProjetoResponseModel[]>([]);
  carregandoPendentes = signal(false);
  erroPendentes = signal<string | null>(null);
  sucessoAcao = signal<string | null>(null);
  processandoId = signal<string | null>(null);
  rejeicaoAbertaId = signal<string | null>(null);
  motivosRejeicao = signal<Record<string, string>>({});
  devolucaoAbertaId = signal<string | null>(null);
  motivosDevolucao = signal<Record<string, string>>({});
  erroAcaoCard = signal<string | null>(null);
  /** Capas que falharam no <img>: o card mostra o bloco neutro no lugar. */
  capasComErro = new Set<string>();

  // --- Exclusão de projeto (SPEC-exclusao-projetos fase 1) ---
  /** Projeto em confirmação de exclusão; null = modal fechado. */
  exclusao = signal<{ id: string; titulo: string } | null>(null);
  motivoExclusao = signal<MotivoRemocao>('PEDIDO_AUTOR');
  excluindo = signal(false);
  erroExclusao = signal<string | null>(null);
  sucessoExclusao = signal<string | null>(null);

  /** Categorias genéricas: o motivo nunca é texto livre (pode conter PII). */
  readonly motivosRemocao: { valor: MotivoRemocao; rotulo: string }[] = [
    { valor: 'PEDIDO_AUTOR', rotulo: 'A pedido do autor' },
    { valor: 'DADOS_PESSOAIS', rotulo: 'Dados pessoais / LGPD' },
    { valor: 'ERRO_AUTORIA', rotulo: 'Erro de autoria' },
    { valor: 'OUTRO', rotulo: 'Outro motivo' },
  ];

  // --- Aba "Removidos" (SPEC-exclusao-projetos §4.5) ---
  removidos = signal<ProjetoRemovidoModel[]>([]);
  carregandoRemovidos = signal(false);
  erroRemovidos = signal<string | null>(null);
  revertendoId = signal<string | null>(null);
  sucessoRemovidos = signal<string | null>(null);

  /** A aba só existe quando há REMOVIDO; depois do purge ela some (AC18). */
  mostrarAbaRemovidos = computed(() => this.removidos().length > 0);

  rotuloMotivoRemocao(valor?: string): string {
    const encontrado = this.motivosRemocao.find((m) => m.valor === valor);
    return encontrado ? encontrado.rotulo : valor || '';
  }

  // --- Derivados das abas ---

  /** Aprovados que o próprio usuário submeteu (aba "Seus Projetos"). */
  totalPublicados = computed(
    () => this.meusProjetos().filter((p) => p.estado === 'APROVADO').length,
  );

  /** Enviados pelo aluno e ainda em análise (aguardando o professor ou reenviado). */
  totalEmAnalise = computed(
    () =>
      this.meusProjetos().filter((p) =>
        ESTADOS_EM_ANALISE.includes(p.estado),
      ).length,
  );

  /** Devolvidos pelo professor, aguardando edição e reenvio do autor. */
  totalDevolvidos = computed(
    () =>
      this.meusProjetos().filter((p) =>
        ESTADOS_DEVOLVIDOS.includes(p.estado),
      ).length,
  );

  /**
   * "Pendentes" é papel-dependente: aluno vê o que mandou e está em análise ou
   * devolvido; professor vê a fila de aprovação (`/projetos/pendentes`).
   */
  totalPendentes = computed(() =>
    this.isProfessor()
      ? this.pendentes().length
      : this.totalEmAnalise() + this.totalDevolvidos(),
  );

  projetosAba = computed<ProjetoResponseModel[]>(() => {
    if (this.abaAtiva() === 'publicados') {
      return this.meusProjetos().filter((p) => p.estado === 'APROVADO');
    }
    // "Removidos" tem lista própria (/projetos/removidos), não vem de /meus.
    if (this.abaAtiva() === 'removidos') {
      return [];
    }
    if (this.isProfessor()) {
      return this.pendentes();
    }
    return this.meusProjetos().filter(
      (p) =>
        ESTADOS_EM_ANALISE.includes(p.estado) ||
        ESTADOS_DEVOLVIDOS.includes(p.estado),
    );
  });

  /** Aba "Pendentes" do aluno em dois blocos visuais (§4.5). */
  readonly pendentesAluno = computed(() => ({
    emAnalise: this.projetosFiltrados().filter((p) =>
      ESTADOS_EM_ANALISE.includes(p.estado),
    ),
    devolvidos: this.projetosFiltrados().filter((p) =>
      ESTADOS_DEVOLVIDOS.includes(p.estado),
    ),
  }));

  /**
   * Linha única de card para "Seus Projetos"/"Pendentes": o aluno vê dois grupos
   * (em análise e devolvidos), os demais papéis veem lista simples.
   */
  readonly itensAba = computed<ItemAbaPendente[]>(() => {
    if (this.abaAtiva() === 'removidos') {
      return [];
    }
    if (this.abaAtiva() === 'pendentes' && !this.isProfessor()) {
      return this.itensPendentesAluno();
    }
    return this.projetosFiltrados().map((projeto) => ({
      tipo: 'projeto' as const,
      projeto,
    }));
  });

  /** Lista única intercalando cabeçalhos de grupo e cards, para um só @for. */
  readonly itensPendentesAluno = computed<ItemAbaPendente[]>(() => {
    const { emAnalise, devolvidos } = this.pendentesAluno();
    const itens: ItemAbaPendente[] = [];
    if (emAnalise.length > 0) {
      itens.push({
        tipo: 'cabecalho',
        id: 'cab-em-analise',
        rotulo: `Em análise (${emAnalise.length})`,
      });
      emAnalise.forEach((projeto) =>
        itens.push({ tipo: 'projeto', projeto }),
      );
    }
    if (devolvidos.length > 0) {
      itens.push({
        tipo: 'cabecalho',
        id: 'cab-devolvidos',
        rotulo: `Devolvidos (${devolvidos.length})`,
      });
      devolvidos.forEach((projeto) =>
        itens.push({ tipo: 'projeto', projeto }),
      );
    }
    return itens;
  });

  carregandoAba = computed(() => {
    if (this.abaAtiva() === 'removidos') {
      return this.carregandoRemovidos();
    }
    return this.abaAtiva() === 'pendentes' && this.isProfessor()
      ? this.carregandoPendentes()
      : this.carregandoMeus();
  });

  erroAba = computed(() => {
    if (this.abaAtiva() === 'removidos') {
      return this.erroRemovidos();
    }
    return this.abaAtiva() === 'pendentes' && this.isProfessor()
      ? this.erroPendentes()
      : this.erroMeus();
  });

  /** Busca local por título, descrição ou instituição (a aba já vem fatiada). */
  projetosFiltrados = computed(() => {
    const lista = this.projetosAba();
    const termo = this.normalizar(this.buscaPerfil());
    if (!termo) {
      return lista;
    }
    return lista.filter(
      (p) =>
        this.normalizar(p.titulo).includes(termo) ||
        this.normalizar(p.descricaoCurta).includes(termo) ||
        this.normalizar(p.instituicaoNome).includes(termo),
    );
  });

  textoPaginacao = computed(() => {
    const total = this.projetosFiltrados().length;
    const rotulo =
      this.abaAtiva() === 'publicados'
        ? this.isProfessor()
          ? 'projetos aprovados'
          : 'projetos publicados'
        : this.abaAtiva() === 'removidos'
          ? 'projetos removidos'
          : 'projetos pendentes';
    return `Exibindo 1–${total} de ${total} ${rotulo}`;
  });

  mensagemVazia = computed(() => {
    if (this.abaAtiva() === 'removidos') {
      return 'Nenhum projeto removido.';
    }
    if (this.abaAtiva() === 'publicados') {
      return this.isProfessor()
        ? 'Nenhum projeto aprovado por você ainda.'
        : 'Você ainda não publicou nenhum projeto.';
    }
    return this.isProfessor()
      ? 'Nenhum projeto aguardando sua aprovação.'
      : 'Nenhum projeto Pendente.';
  });

  notaVazia = computed(() => {
    if (this.abaAtiva() === 'removidos') {
      return 'Projetos removidos aparecem aqui por até 14 dias, com a opção de reverter.';
    }
    if (this.abaAtiva() === 'publicados') {
      return this.isProfessor()
        ? 'Quando você aprovar um projeto, ele aparece aqui.'
        : 'Projetos aprovados pelo professor aparecem aqui.';
    }
    return this.isProfessor()
      ? 'Projetos indicados ao seu e-mail institucional aparecem aqui para revisão.'
      : 'Projetos enviados aparecem aqui até o professor responsável avaliar.';
  });

  contadorVinculos = computed(
    () => `${this.selecao().length} de ${this.LIMITE_VINCULOS} unidades`,
  );
  noTeto = computed(() => this.selecao().length >= this.LIMITE_VINCULOS);
  temAlteracoes = computed(() => {
    const salvos = this.vinculos()
      .map((v) => v.id)
      .sort();
    const atuais = this.selecao()
      .map((v) => v.id)
      .sort();
    return (
      salvos.length !== atuais.length ||
      salvos.some((id, i) => id !== atuais[i])
    );
  });

  /** Avatar quadrado com duas iniciais, como no mock. */
  iniciais = computed(() => this.calcularIniciais(this.usuario()?.nome));

  iniciaisEdicao = computed(() =>
    this.calcularIniciais(this.editarNome() || this.usuario()?.nome),
  );

  previewFotoPerfil = computed(() => this.resolverUrlMidia(this.editarFotoUrl()));

  podeSalvarPerfil = computed(() => {
    const nome = this.editarNome().trim();
    return (
      !this.salvandoPerfil() &&
      !this.enviandoFotoPerfil() &&
      nome.length >= 2 &&
      nome.length <= this.LIMITE_NOME &&
      this.editarDescricao().length <= this.LIMITE_DESCRICAO
    );
  });

  private calcularIniciais(nomeBruto?: string | null): string {
    const nome = (nomeBruto ?? '').trim();
    if (!nome) {
      return '?';
    }
    const partes = nome.split(/\s+/);
    const primeira = partes[0].charAt(0);
    const segunda = partes.length > 1 ? partes[partes.length - 1].charAt(0) : '';
    return (primeira + segunda).toUpperCase();
  }

  /** "Fatec Ipiranga / Fatec São Paulo" a partir dos vínculos do professor. */
  instituicoesResumo = computed(() => {
    const lista = this.vinculos();
    if (lista.length === 0) {
      return '';
    }
    return lista.map((i) => i.nome).join(' / ');
  });

  async ngOnInit(): Promise<void> {
    const logado = await this.authService.obterUsuarioLogado();
    if (!logado) {
      // O guard barra a rota, mas a sessão pode vencer com a tela aberta.
      await this.router.navigateByUrl('/');
      return;
    }
    this.usuario.set(logado);
    this.carregarMeuPerfil();

    // Deep link opcional: /perfil?instituicoes=1 rola até a seção de vínculos.
    if (this.route.snapshot.queryParamMap.get('instituicoes') === '1') {
      setTimeout(() => this.irParaInstituicoes(), 200);
    }

    if (logado.role === 'PROFESSOR') {
      this.carregarVinculos();
      this.carregarPendentes();
    }
    this.carregarMeusProjetos();
    // Aba "Removidos" (§4.5): só aparece se houver REMOVIDO; o endpoint é seguro
    // para qualquer papel autenticado.
    this.carregarRemovidos();
  }

  ngOnDestroy(): void {
    if (
      typeof document !== 'undefined' &&
      this.overflowAnteriorDoBodyModal !== null
    ) {
      document.body.style.overflow = this.overflowAnteriorDoBodyModal;
      this.overflowAnteriorDoBodyModal = null;
    }
  }

  /** Sincroniza nome, foto e descrição direto do back-end para não depender de cache antigo. */
  carregarMeuPerfil(): void {
    if (typeof this.projetoService.obterMeuPerfil !== 'function') {
      return;
    }
    this.projetoService.obterMeuPerfil().subscribe({
      next: (dados) => {
        const atual = this.usuario();
        if (!atual) return;
        const atualizado: UsuarioLogado = {
          ...atual,
          id: dados.id || atual.id,
          nome: dados.nome || atual.nome,
          email: dados.email || atual.email,
          foto: this.resolverUrlMidia(dados.fotoUrl) || undefined,
          descricao: dados.descricao || undefined,
        };
        this.usuario.set(atualizado);
        if (typeof this.authService.atualizarPerfilSessao === 'function') {
          this.authService.atualizarPerfilSessao({
            nome: dados.nome,
            fotoUrl: dados.fotoUrl ?? null,
            descricao: dados.descricao ?? null,
          });
        }
      },
      error: (err) => {
        console.warn('Não foi possível sincronizar os dados do perfil com o servidor:', err);
      },
    });
  }

  /** "Seus Projetos" em todos os estados; as abas fatiam no cliente. */
  carregarMeusProjetos(): void {
    this.carregandoMeus.set(true);
    this.erroMeus.set(null);
    this.projetoService.obterMeusProjetos().subscribe({
      next: (projetos) => {
        this.meusProjetos.set(projetos ?? []);
        this.carregandoMeus.set(false);
        this.carregando.set(false);
      },
      error: (err) => {
        console.error('Erro ao carregar projetos do perfil:', err);
        // Identidade do token continua exibida: o que falhou foi o contexto,
        // não a sessão (DESIGN 4.6, estado de erro).
        this.erroMeus.set(
          'Não foi possível carregar seus projetos agora. Tente novamente mais tarde.',
        );
        this.carregandoMeus.set(false);
        this.carregando.set(false);
      },
    });
  }

  /** Vínculos + catálogo com falhas independentes: um lado bom nunca é apagado pelo outro. */
  carregarVinculos(): void {
    this.carregandoVinculos.set(true);
    this.erroVinculos.set(null);
    forkJoin({
      catalogo: this.projetoService
        .listarInstituicoes()
        .pipe(catchError(() => of(null))),
      vinculos: this.projetoService
        .obterMeusVinculos()
        .pipe(catchError(() => of(null))),
    }).subscribe(({ catalogo, vinculos }) => {
      if (vinculos === null) {
        this.erroVinculos.set(
          'Não foi possível carregar suas instituições agora. Verifique sua conexão.',
        );
      } else {
        // Garante ordem por nome como o servidor promete.
        const ordenados = [...(vinculos ?? [])].sort((a, b) =>
          a.nome.localeCompare(b.nome, 'pt-BR'),
        );
        this.vinculos.set(ordenados);
        // A seleção só é sincronizada quando os vínculos carregaram de verdade:
        // uma falha transitória do catálogo jamais zera vínculos salvos
        // (PUT [] acidental apagaria tudo).
        this.selecao.set([...ordenados]);
      }
      if (catalogo === null) {
        this.erroVinculos.set(
          'Não foi possível carregar suas instituições agora. Verifique sua conexão.',
        );
      } else {
        const ativas = (catalogo ?? []).filter((i) => i.ativo);
        this.catalogo.set(ativas);
      }
      this.carregandoVinculos.set(false);
      this.carregando.set(false);
    });
  }

  /** Pendentes onde o professor é o responsável indicado (vínculo não é barreira). */
  carregarPendentes(): void {
    this.carregandoPendentes.set(true);
    this.erroPendentes.set(null);
    this.projetoService.listarPendentesAprovacao().subscribe({
      next: (lista) => {
        this.pendentes.set(lista ?? []);
        this.carregandoPendentes.set(false);
      },
      error: (err) => {
        console.error('Erro ao carregar pendentes para aprovação:', err);
        this.erroPendentes.set(
          mensagemErroAmigavel(
            err,
            'Não foi possível carregar os projetos pendentes agora. Tente novamente.',
          ),
        );
        this.carregandoPendentes.set(false);
      },
    });
  }

  tentarNovamentePendentes(): void {
    this.carregarPendentes();
  }

  recarregarAba(): void {
    if (this.abaAtiva() === 'removidos') {
      this.carregarRemovidos();
      return;
    }
    if (this.abaAtiva() === 'pendentes' && this.isProfessor()) {
      this.carregarPendentes();
    } else {
      this.carregarMeusProjetos();
    }
  }

  // --- Removidos (SPEC-exclusao-projetos §4.5) ---

  /** Carrega /projetos/removidos; a aba só é exibida se a lista vier não vazia. */
  carregarRemovidos(): void {
    // Guarda para suítes/mocks que ainda não expõem o método: sem ele a aba
    // simplesmente não aparece, em vez de derrubar a tela.
    if (typeof this.projetoService.listarProjetosRemovidos !== 'function') {
      return;
    }
    this.carregandoRemovidos.set(true);
    this.erroRemovidos.set(null);
    this.projetoService.listarProjetosRemovidos().subscribe({
      next: (lista) => {
        this.removidos.set(lista ?? []);
        this.carregandoRemovidos.set(false);
      },
      error: (err) => {
        console.error('Erro ao carregar projetos removidos:', err);
        this.erroRemovidos.set(
          mensagemErroAmigavel(
            err,
            'Não foi possível carregar os projetos removidos agora. Tente novamente.',
          ),
        );
        this.carregandoRemovidos.set(false);
      },
    });
  }

  reverterProjetoRemovido(id: string): void {
    if (this.revertendoId()) {
      return;
    }
    this.revertendoId.set(id);
    this.erroRemovidos.set(null);
    this.sucessoRemovidos.set(null);
    this.projetoService.reverterProjetoRemovido(id).subscribe({
      next: (revertido) => {
        this.revertendoId.set(null);
        this.removidos.set(this.removidos().filter((r) => r.id !== id));
        this.meusProjetos.set([...this.meusProjetos(), revertido]);
        this.sucessoRemovidos.set(`"${revertido.titulo}" está no ar novamente.`);
      },
      error: (err) => {
        console.error('Erro ao reverter projeto removido:', err);
        this.revertendoId.set(null);
        this.erroRemovidos.set(
          mensagemErroAmigavel(
            err,
            'Não foi possível reverter o projeto agora. Tente novamente.',
          ),
        );
      },
    });
  }

  selecionarAba(aba: AbaPerfil): void {
    if (this.abaAtiva() === aba) {
      return;
    }
    this.abaAtiva.set(aba);
    // Erros e sucessos são da aba: trocar de aba não arrasta o aviso da outra.
    this.erroPendentes.set(null);
    this.erroAcaoCard.set(null);
    this.sucessoAcao.set(null);
    this.sucessoRemovidos.set(null);
    this.rejeicaoAbertaId.set(null);
    this.devolucaoAbertaId.set(null);
  }

  ehOrientador(p: ProjetoResponseModel): boolean {
    const u = this.usuario();
    if (!u || u.role !== 'PROFESSOR') {
      return false;
    }
    if (u.id && p.professorResponsavelId && u.id === p.professorResponsavelId) {
      return true;
    }
    if (u.email && p.emailProfessorResponsavel) {
      return (
        u.email.trim().toLowerCase() ===
        p.emailProfessorResponsavel.trim().toLowerCase()
      );
    }
    return false;
  }

  abrirDevolucaoCard(id: string): void {
    this.devolucaoAbertaId.set(id);
    this.rejeicaoAbertaId.set(null);
    this.erroAcaoCard.set(null);
    this.sucessoAcao.set(null);
  }

  fecharDevolucaoCard(): void {
    this.devolucaoAbertaId.set(null);
    this.erroAcaoCard.set(null);
  }

  onMotivoDevolucao(id: string, valor: string): void {
    this.motivosDevolucao.set({ ...this.motivosDevolucao(), [id]: valor });
  }

  confirmarDevolucaoCard(id: string): void {
    const motivo = (this.motivosDevolucao()[id] || '').trim();
    if (!motivo) {
      this.erroAcaoCard.set('Descreva a requisição de mudança para enviar ao aluno.');
      return;
    }
    if (this.processandoId()) {
      return;
    }
    this.processandoId.set(id);
    this.erroAcaoCard.set(null);
    this.sucessoAcao.set(null);
    this.projetoService.devolverProjeto(id, { motivo }).subscribe({
      next: (devolvido) => {
        this.meusProjetos.set(
          this.meusProjetos().map((p) => (p.id === id ? devolvido : p)),
        );
        this.pendentes.set(this.pendentes().filter((p) => p.id !== id));
        this.processandoId.set(null);
        this.devolucaoAbertaId.set(null);
        const anteriores = { ...this.motivosDevolucao() };
        delete anteriores[id];
        this.motivosDevolucao.set(anteriores);
        this.sucessoAcao.set(
          `Projeto "${devolvido.titulo}" devolvido ao aluno com requisição de mudança e aviso por e-mail.`,
        );
      },
      error: (err) => {
        console.error('Erro ao devolver projeto:', err);
        this.processandoId.set(null);
        this.erroAcaoCard.set(
          mensagemErroAmigavel(
            err,
            'Não foi possível enviar a requisição de mudança agora. Tente novamente.',
          ),
        );
      },
    });
  }

  abrirRejeicao(id: string): void {
    this.rejeicaoAbertaId.set(id);
    this.devolucaoAbertaId.set(null);
    this.erroPendentes.set(null);
    this.erroAcaoCard.set(null);
    this.sucessoAcao.set(null);
  }

  fecharRejeicao(): void {
    this.rejeicaoAbertaId.set(null);
  }

  onMotivoRejeicao(id: string, valor: string): void {
    this.motivosRejeicao.set({ ...this.motivosRejeicao(), [id]: valor });
  }

  confirmarRejeicao(id: string): void {
    const motivo = (this.motivosRejeicao()[id] || '').trim();
    if (!motivo) {
      this.erroPendentes.set('Informe o motivo da rejeição para o aluno.');
      return;
    }
    if (this.processandoId()) {
      return;
    }
    this.processandoId.set(id);
    this.erroPendentes.set(null);
    this.sucessoAcao.set(null);
    this.projetoService.rejeitarProjeto(id, motivo).subscribe({
      next: (rejeitado) => {
        this.pendentes.set(this.pendentes().filter((p) => p.id !== id));
        this.processandoId.set(null);
        this.rejeicaoAbertaId.set(null);
        this.sucessoAcao.set(
          `Projeto "${rejeitado.titulo}" rejeitado com retorno ao aluno.`,
        );
      },
      error: (err) => {
        console.error('Erro ao rejeitar projeto:', err);
        this.processandoId.set(null);
        this.erroPendentes.set(
          mensagemErroAmigavel(
            err,
            'Não foi possível rejeitar o projeto agora. Tente novamente.',
          ),
        );
      },
    });
  }

  tentarNovamenteVinculos(): void {
    // Retry só da seção de vínculos: não dispara a rede dos pendentes.
    this.carregarVinculos();
  }

  // --- Exclusão (SPEC-exclusao-projetos fase 1) ---

  /** O card só mostra "Excluir" quando o projeto é do usuário logado. */
  podeExcluir(p: ProjetoResponseModel): boolean {
    return p?.autorId != null && p.autorId === this.usuario()?.id;
  }

  abrirExclusao(id: string, titulo: string): void {
    this.exclusao.set({ id, titulo });
    this.motivoExclusao.set('PEDIDO_AUTOR');
    this.erroExclusao.set(null);
    this.sucessoExclusao.set(null);
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      this.ultimoFocoAntesDoModal = document.activeElement;
    }
    this.aplicarTravaDeRolagemModal();
    setTimeout(() => this.modalExclusao?.nativeElement.focus(), 0);
  }

  fecharExclusao(): void {
    if (this.excluindo()) {
      return;
    }
    this.exclusao.set(null);
    this.erroExclusao.set(null);
    this.aplicarTravaDeRolagemModal();
    this.restaurarFocoModal();
  }

  confirmarExclusao(): void {
    const alvo = this.exclusao();
    if (!alvo || this.excluindo()) {
      return;
    }
    this.excluindo.set(true);
    this.erroExclusao.set(null);
    this.sucessoExclusao.set(null);
    this.projetoService
      .excluirProjeto(alvo.id, { motivoRemocao: this.motivoExclusao() })
      .subscribe({
        next: (resultado) => {
          this.excluindo.set(false);
          // Fechar pelo caminho normal: restaura foco e a rolagem do body.
          this.fecharExclusao();
          this.meusProjetos.set(
            this.meusProjetos().filter((p) => p.id !== alvo.id),
          );
          this.pendentes.set(this.pendentes().filter((p) => p.id !== alvo.id));
          // Soft delete de APROVADO passa a existir em /removidos: a aba precisa aparecer.
          this.carregarRemovidos();
          this.sucessoExclusao.set(
            resultado.estado === 'REMOVIDO'
              ? `"${resultado.titulo}" saiu do ar. Você pode reverter em até 14 dias.`
              : `"${resultado.titulo}" foi excluído.`,
          );
        },
        error: (err) => {
          console.error('Erro ao excluir projeto:', err);
          this.excluindo.set(false);
          this.erroExclusao.set(
            mensagemErroAmigavel(
              err,
              'Não foi possível excluir o projeto agora. Tente novamente.',
            ),
          );
        },
      });
  }

  // --- Autocomplete multi (tipo-para-revelar, Frame B §3) ---
  onBuscaVinculo(termo: string): void {
    this.buscaVinculo = termo;
    this.tetoRecusado.set(false);
    // Consulta vazia: sem popup (State Patterns).
    if (!termo.trim()) {
      this.sugestoesVinculo = [];
      this.totalEncontradas = 0;
      this.mostrarDropdownVinculo.set(false);
      this.destaqueVinculo = -1;
      return;
    }
    this.mostrarDropdownVinculo.set(true);
    this.aplicarFiltroVinculos();
  }

  abrirDropdownVinculo(): void {
    if (!this.buscaVinculo.trim() || this.carregandoVinculos()) {
      return;
    }
    this.mostrarDropdownVinculo.set(true);
    this.aplicarFiltroVinculos();
  }

  ocultarDropdownVinculoComDelay(): void {
    // Delay curto para o mousedown da opção vencer a corrida com o blur.
    setTimeout(() => {
      this.mostrarDropdownVinculo.set(false);
      this.destaqueVinculo = -1;
    }, 150);
  }

  private aplicarFiltroVinculos(): void {
    const termo = this.normalizar(this.buscaVinculo);
    const selecionados = new Set(this.selecao().map((s) => s.id));
    const encontradas = this.catalogo().filter((inst) => {
      if (selecionados.has(inst.id)) {
        return false;
      }
      return (
        this.normalizar(inst.nome).includes(termo) ||
        this.normalizar(inst.cidade || '').includes(termo) ||
        this.normalizar(inst.codigoUnidade || '').includes(termo) ||
        this.normalizar(inst.regiaoAdministrativa || '').includes(termo)
      );
    });
    // Contagem anunciada no aria-live é o total real, não as linhas renderizadas.
    this.totalEncontradas = encontradas.length;
    this.sugestoesVinculo = encontradas.slice(0, this.LIMITE_SUGESTOES);
    this.destaqueVinculo = this.sugestoesVinculo.length > 0 ? 0 : -1;
  }

  adicionarVinculo(inst: InstituicaoOption): void {
    if (this.selecao().some((s) => s.id === inst.id)) {
      return;
    }
    if (this.selecao().length >= this.LIMITE_VINCULOS) {
      // Teto: recusa inline em cinza, popup continua aberto, sem modal.
      this.tetoRecusado.set(true);
      return;
    }
    this.tetoRecusado.set(false);
    this.selecao.set([...this.selecao(), inst]);
    this.sucessoVinculos.set(null);
    this.erroSalvarVinculos.set(null);
    // Cada confirmação acrescenta um chip e reabre a consulta.
    this.buscaVinculo = '';
    this.sugestoesVinculo = [];
    this.totalEncontradas = 0;
    this.mostrarDropdownVinculo.set(false);
    this.destaqueVinculo = -1;
  }

  removerVinculo(id: string): void {
    this.tetoRecusado.set(false);
    this.selecao.set(this.selecao().filter((s) => s.id !== id));
    this.sucessoVinculos.set(null);
  }

  cancelarEdicaoVinculos(): void {
    this.selecao.set([...this.vinculos()]);
    this.buscaVinculo = '';
    this.sugestoesVinculo = [];
    this.mostrarDropdownVinculo.set(false);
    this.tetoRecusado.set(false);
    this.erroSalvarVinculos.set(null);
    this.sucessoVinculos.set(null);
  }

  salvarVinculos(): void {
    if (this.salvandoVinculos() || !this.temAlteracoes()) {
      return;
    }
    this.salvandoVinculos.set(true);
    this.erroSalvarVinculos.set(null);
    this.sucessoVinculos.set(null);
    const ids = this.selecao().map((s) => s.id);
    this.projetoService.salvarMeusVinculos(ids).subscribe({
      next: (persistidos) => {
        const ordenados = [...(persistidos ?? [])].sort((a, b) =>
          a.nome.localeCompare(b.nome, 'pt-BR'),
        );
        this.vinculos.set(ordenados);
        this.selecao.set([...ordenados]);
        this.salvandoVinculos.set(false);
        this.sucessoVinculos.set(
          ordenados.length === 0
            ? 'Vínculos atualizados. Você está sem instituições vinculadas.'
            : `Vínculos atualizados: ${ordenados.length} de ${this.LIMITE_VINCULOS} unidades.`,
        );
      },
      error: (err) => {
        console.error('Erro ao salvar vínculos do professor:', err);
        this.salvandoVinculos.set(false);
        // Mantém chips e contagem; mostra o envelope do servidor em painel neutro.
        this.erroSalvarVinculos.set(
          mensagemErroAmigavel(
            err,
            'Não foi possível salvar os vínculos agora. Tente novamente.',
          ),
        );
      },
    });
  }

  onVinculoKeydown(event: KeyboardEvent): void {
    if (!this.mostrarDropdownVinculo() || this.sugestoesVinculo.length === 0) {
      if (event.key === 'ArrowDown' && this.buscaVinculo.trim()) {
        event.preventDefault();
        this.abrirDropdownVinculo();
      }
      return;
    }
    const total = this.sugestoesVinculo.length;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.destaqueVinculo = (this.destaqueVinculo + 1) % total;
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.destaqueVinculo = (this.destaqueVinculo - 1 + total) % total;
        break;
      case 'Home':
        event.preventDefault();
        this.destaqueVinculo = 0;
        break;
      case 'End':
        event.preventDefault();
        this.destaqueVinculo = total - 1;
        break;
      case 'Enter': {
        event.preventDefault();
        const alvo =
          this.sugestoesVinculo[this.destaqueVinculo] ??
          this.sugestoesVinculo[0];
        if (alvo) {
          this.adicionarVinculo(alvo);
        }
        break;
      }
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        this.mostrarDropdownVinculo.set(false);
        this.destaqueVinculo = -1;
        break;
    }
  }

  limparBuscaVinculo(): void {
    this.buscaVinculo = '';
    this.sugestoesVinculo = [];
    this.totalEncontradas = 0;
    this.mostrarDropdownVinculo.set(false);
    this.destaqueVinculo = -1;
  }

  getLogoUrl(codigoUnidade?: string): string {
    return codigoUnidade ? `/logos-fatec/${codigoUnidade}.png` : '';
  }

  onLogoError(codigoUnidade: string): void {
    this.logosComErro.add(codigoUnidade);
  }

  temLogoValida(codigoUnidade: string): boolean {
    return !this.logosComErro.has(codigoUnidade);
  }

  // --- Ações de identidade ---

  /** "Mudar Instituição": professor abre o modal de vínculos; aluno recebe aviso. */
  irParaInstituicoes(): void {
    if (!this.isProfessor()) {
      this.anunciarEmBreve('Mudar instituição');
      return;
    }
    this.abrirModalVinculos();
  }

  /** Abre o modal: foco entra no diálogo e o body perde a rolagem. */
  abrirModalVinculos(): void {
    this.modalVinculosAberto.set(true);
    if (
      typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLElement
    ) {
      this.ultimoFocoAntesDoModal = document.activeElement;
    }
    this.aplicarTravaDeRolagemModal();
    // O @if só cria o nó na próxima detecção de mudanças: foco depois dela.
    setTimeout(() => this.modalVinculos?.nativeElement.focus(), 0);
  }

  /** Fecha sem salvar: a seleção local fica intacta para a próxima abertura. */
  fecharModalVinculos(): void {
    if (!this.modalVinculosAberto()) {
      return;
    }
    this.modalVinculosAberto.set(false);
    this.aplicarTravaDeRolagemModal();
    this.restaurarFocoModal();
  }

  // --- Modal "Editar perfil" (nome, foto e descrição) ---

  abrirModalEditarPerfil(): void {
    const u = this.usuario();
    if (!u) return;
    this.editarNome.set((u.nome ?? '').slice(0, this.LIMITE_NOME));
    this.editarDescricao.set(this.sanitizarDescricao(u.descricao ?? ''));
    this.editarFotoUrl.set(this.normalizarFotoParaApi(u.foto ?? null));
    this.erroEditarPerfil.set(null);
    this.modalEditarPerfilAberto.set(true);
    if (
      typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLElement
    ) {
      this.ultimoFocoAntesDoModal = document.activeElement;
    }
    this.aplicarTravaDeRolagemModal();
    setTimeout(() => this.modalEditarPerfil?.nativeElement.focus(), 0);
  }

  fecharModalEditarPerfil(): void {
    if (
      !this.modalEditarPerfilAberto() ||
      this.salvandoPerfil() ||
      this.enviandoFotoPerfil()
    ) {
      return;
    }
    this.modalEditarPerfilAberto.set(false);
    this.erroEditarPerfil.set(null);
    this.aplicarTravaDeRolagemModal();
    this.restaurarFocoModal();
  }

  acionarSeletorFoto(): void {
    this.inputFotoPerfil?.nativeElement.click();
  }

  onSelecionarFotoPerfil(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    const arquivo = input?.files?.[0];
    if (input) {
      input.value = '';
    }
    if (!arquivo) return;

    this.erroEditarPerfil.set(null);

    if (!this.TIPOS_FOTO_PERMITIDOS.has((arquivo.type || '').toLowerCase())) {
      this.erroEditarPerfil.set(
        'Formato não suportado. Envie uma imagem PNG, JPG ou WEBP.',
      );
      return;
    }
    if (arquivo.size > this.TAMANHO_MAX_FOTO_BYTES) {
      this.erroEditarPerfil.set(
        'A imagem excede o limite de 10 MB. Escolha um arquivo menor.',
      );
      return;
    }

    this.enviandoFotoPerfil.set(true);
    this.projetoService.uploadImagem(arquivo).subscribe({
      next: (resp) => {
        this.enviandoFotoPerfil.set(false);
        this.editarFotoUrl.set(resp.url);
      },
      error: (err) => {
        console.error('Erro ao enviar foto de perfil:', err);
        this.enviandoFotoPerfil.set(false);
        this.erroEditarPerfil.set(
          mensagemErroAmigavel(
            err,
            'Não foi possível enviar a foto de perfil. Tente novamente.',
          ),
        );
      },
    });
  }

  removerFotoPerfil(): void {
    this.editarFotoUrl.set(null);
    this.erroEditarPerfil.set(null);
  }

  onEditarDescricaoChange(valor: string): void {
    this.editarDescricao.set(this.sanitizarDescricao(valor));
  }

  private sanitizarDescricao(valor: string): string {
    return (valor ?? '')
      .replace(/[\r\n]+/g, ' ')
      .slice(0, this.LIMITE_DESCRICAO);
  }

  salvarPerfil(): void {
    if (!this.podeSalvarPerfil()) {
      return;
    }
    const nome = this.editarNome().trim();
    const descricao = this.sanitizarDescricao(this.editarDescricao()).trim() || null;
    const fotoUrl = this.normalizarFotoParaApi(this.editarFotoUrl());

    this.salvandoPerfil.set(true);
    this.erroEditarPerfil.set(null);
    this.sucessoPerfil.set(null);

    this.projetoService
      .atualizarMeuPerfil({ nome, descricao, fotoUrl })
      .subscribe({
        next: (salvo) => {
          this.salvandoPerfil.set(false);
          const atual = this.usuario();
          if (atual) {
            this.usuario.set({
              ...atual,
              nome: salvo.nome,
              foto: this.resolverUrlMidia(salvo.fotoUrl) || undefined,
              descricao: salvo.descricao || undefined,
            });
          }
          if (typeof this.authService.atualizarPerfilSessao === 'function') {
            this.authService.atualizarPerfilSessao({
              nome: salvo.nome,
              fotoUrl: salvo.fotoUrl ?? null,
              descricao: salvo.descricao ?? null,
            });
          }
          this.fecharModalEditarPerfil();
          this.sucessoPerfil.set('Perfil atualizado com sucesso.');
          setTimeout(() => this.sucessoPerfil.set(null), 4000);
        },
        error: (err) => {
          console.error('Erro ao atualizar perfil:', err);
          this.salvandoPerfil.set(false);
          this.erroEditarPerfil.set(
            mensagemErroAmigavel(
              err,
              'Não foi possível salvar as alterações do perfil. Tente novamente.',
            ),
          );
        },
      });
  }

  private resolverUrlMidia(raw?: string | null): string {
    const limpa = (raw ?? '').trim();
    if (!limpa) return '';
    if (/^(https?:\/\/|data:|blob:)/i.test(limpa)) return limpa;
    if (limpa.startsWith('/uploads/')) return `${environment.apiUrl}${limpa}`;
    return limpa;
  }

  private normalizarFotoParaApi(raw?: string | null): string | null {
    const limpa = (raw ?? '').trim();
    if (!limpa) return null;
    const prefixoApi = `${environment.apiUrl}/uploads/`;
    if (limpa.startsWith(prefixoApi)) {
      return `/uploads/${limpa.slice(prefixoApi.length)}`;
    }
    return limpa;
  }

  private restaurarFocoModal(): void {
    const alvo = this.ultimoFocoAntesDoModal;
    this.ultimoFocoAntesDoModal = null;
    if (alvo && typeof document !== 'undefined' && document.contains(alvo)) {
      alvo.focus();
    }
  }

  private aplicarTravaDeRolagemModal(): void {
    if (typeof document === 'undefined') return;
    if (
      this.modalVinculosAberto() ||
      this.exclusao() ||
      this.modalEditarPerfilAberto()
    ) {
      if (this.overflowAnteriorDoBodyModal === null) {
        this.overflowAnteriorDoBodyModal = document.body.style.overflow;
      }
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = this.overflowAnteriorDoBodyModal ?? '';
      this.overflowAnteriorDoBodyModal = null;
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.fecharEditarPerfilPorEscape();
    this.fecharExclusao();
    this.fecharModalVinculos();
  }

  private fecharEditarPerfilPorEscape(): void {
    if (this.modalEditarPerfilAberto()) {
      this.fecharModalEditarPerfil();
    }
  }

  anunciarEmBreve(rotulo: string): void {
    this.avisoGeral.set(`${rotulo} estará disponível em breve.`);
    setTimeout(() => this.avisoGeral.set(null), 4000);
  }

  // --- Card ---

  /** Capa do projeto: absolutas/data/blob passam direto; "/uploads/x" vai para a API. */
  capaUrl(p: ProjetoResponseModel): string {
    const raw = p?.imagemCapaUrl ?? '';
    if (!raw || this.capasComErro.has(p.id)) return '';
    if (/^(https?:\/\/|data:|blob:)/i.test(raw)) return raw;
    if (raw.startsWith('/uploads/')) return `${environment.apiUrl}${raw}`;
    return raw;
  }

  onCapaErro(id: string): void {
    this.capasComErro.add(id);
  }

  /** "11/09/2026" a partir do ISO do `criadoEm`; string vazia quando inválido. */
  dataFormatada(iso?: string): string {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }

  private normalizar(texto: string): string {
    return (texto || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }
}
