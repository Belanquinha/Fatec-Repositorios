import {
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  AfterViewInit,
  AfterViewChecked,
  OnDestroy,
  ViewChild,
  inject,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import EditorJS, { I18nConfig, OutputData } from '@editorjs/editorjs';
import Header from '@editorjs/header';
import List from '@editorjs/list';
import CodeTool from '@editorjs/code';
import Quote from '@editorjs/quote';
import ImageTool from '@editorjs/image';

import { ProjetoService } from '../../core/services/projeto.service';
import { BreadcrumbService } from '../../core/services/breadcrumb.service';
import { HttpEventType } from '@angular/common/http';
import {
  CursoOption,
  InstituicaoOption,
  ProjetoCreatePayload,
  ProjetoResponseModel,
  TipoProjeto,
} from '../../core/models/projeto.model';
import { ExecutavelZipInfo, listarExecutaveisNoZip } from '../../core/utils/zip-inspector';
import { environment } from '../../../environments/environment';

interface IntegranteLocal {
  id: number;
  nome: string;
  linkedin: string;
}

/**
 * Teto de imagem (capa + blocos do Editor.js), espelhando o back-end
 * (`multipart.max-file-size: 10MB` + `FileStorageService`). O front recusa
 * antes de enviar para que o usuário veja a mensagem na hora, em vez de um
 * 413 do nginx / 400 genérico depois do upload.
 */
const MAX_IMAGEM_BYTES = 10 * 1024 * 1024;
const MAX_JOGO_ZIP_BYTES = 500 * 1024 * 1024;
const TIPOS_IMAGEM_PERMITIDOS = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
];
/** Guarda do POST /projetos: abaixo do `client_max_body_size 12m` do nginx. */
const MAX_PAYLOAD_BYTES = 11 * 1024 * 1024;

const EDITORJS_I18N_PT_BR: I18nConfig = {
  messages: {
    ui: {
      blockTunes: {
        toggler: {
          'Click to tune': 'Clique para ajustar',
          'or drag to move': 'ou arraste para mover',
        },
      },
      inlineToolbar: {
        converter: {
          'Convert to': 'Converter para',
        },
      },
      toolbar: {
        toolbox: {
          Add: 'Adicionar',
        },
      },
      popover: {
        Filter: 'Filtrar',
        'Nothing found': 'Nada encontrado',
        'Convert to': 'Converter para',
      },
    },
    toolNames: {
      Text: 'Texto',
      Heading: 'Título',
      List: 'Lista',
      'Ordered List': 'Lista numerada',
      'Unordered List': 'Lista com marcadores',
      Checklist: 'Lista de tarefas',
      Code: 'Código',
      Quote: 'Citação',
      Image: 'Imagem',
      Bold: 'Negrito',
      Italic: 'Itálico',
      Link: 'Link',
    },
    tools: {
      header: {
        'Heading 1': 'Título 1',
        'Heading 2': 'Título 2',
        'Heading 3': 'Título 3',
        'Heading 4': 'Título 4',
        'Heading 5': 'Título 5',
        'Heading 6': 'Título 6',
      },
      list: {
        Unordered: 'Com marcadores',
        Ordered: 'Numerada',
        Checklist: 'Lista de tarefas',
        'Start with': 'Iniciar em',
        'Counter type': 'Tipo de marcador',
        Numeric: 'Numérico',
        'Lower Roman': 'Romano minúsculo',
        'Upper Roman': 'Romano maiúsculo',
        'Lower Alpha': 'Alfabético minúsculo',
        'Upper Alpha': 'Alfabético maiúsculo',
      },
      quote: {
        'Align Left': 'Alinhar à esquerda',
        'Align Center': 'Centralizar',
      },
      image: {
        'Select an Image': 'Selecionar uma imagem',
        Caption: 'Legenda',
        'With border': 'Com borda',
        'Stretch image': 'Expandir imagem',
        'With background': 'Com fundo',
        'With caption': 'Com legenda',
        'Couldn’t upload image. Please try another.':
          'Não foi possível enviar a imagem. Tente outra.',
      },
      link: {
        'Add a link': 'Adicionar um link',
      },
      stub: {
        'The block can not be displayed correctly.':
          'O bloco não pode ser exibido corretamente.',
        Error: 'Erro',
      },
      convertTo: {
        'Convert to': 'Converter para',
      },
    },
    blockTunes: {
      delete: {
        Delete: 'Excluir',
        'Click to delete': 'Clique para excluir',
      },
      moveUp: {
        'Move up': 'Mover para cima',
      },
      moveDown: {
        'Move down': 'Mover para baixo',
      },
    },
  },
};

function validarArquivoImagem(file: File): string | null {
  if (!TIPOS_IMAGEM_PERMITIDOS.includes((file.type || '').toLowerCase())) {
    return 'Tipo de arquivo não permitido. Use PNG, JPG, JPEG ou WEBP.';
  }
  if (file.size > MAX_IMAGEM_BYTES) {
    return `Imagem de ${(file.size / 1024 / 1024).toFixed(1)}MB excede o limite de 10MB. Comprima ou escolha um arquivo menor.`;
  }
  return null;
}

@Component({
  selector: 'app-upload-projeto',
  standalone: true,
  imports: [ReactiveFormsModule, FormsModule, CommonModule],
  templateUrl: './upload-projeto.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './upload-projeto.css',
})
export class UploadProjeto implements OnInit, AfterViewInit, OnDestroy {
  private projetoService = inject(ProjetoService);
  private breadcrumbService = inject(BreadcrumbService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);

  secaoAtual = 1;
  totalSecoes = 4;

  // Seção 1: Dados Gerais & Capa
  titulo = '';
  descricaoCurta = '';
  capaArquivo: File | null = null;
  capaPreview = signal<string | null>(null);
  imagemCapaUrl: string | null = null;

  // Seção 2: Instituição & Validação Acadêmica
  @ViewChild('inputInstituicao')
  private inputInstituicao?: ElementRef<HTMLInputElement>;
  private readonly limiteSugestoes = 50;
  instituicaoId = '';
  instituicaoSelecionadaObjeto = signal<InstituicaoOption | null>(null);
  instituicoes = signal<InstituicaoOption[]>([]);
  instituicoesFiltradas: InstituicaoOption[] = [];
  instituicoesEncontradas = 0;
  buscaInstituicao = '';
  mostrarDropdownInstituicao = signal(false);
  instituicaoDestaque = -1;
  carregandoInstituicoes = signal(false);
  erroCarregarInstituicoes = signal(false);

  // Curso oferecido pela Instituição
  cursoId = '';
  cursosDaInstituicao = signal<CursoOption[]>([]);
  carregandoCursos = signal(false);
  erroCarregarCursos = signal(false);

  /**
   * Campo de e-mail do professor (Story 3.2, decisão 2026-10-26): somente
   * e-mail, sem autocomplete por nome — o aluno digita o endereço direto e a
   * validação de formato acontece no envio. E-mails fora do tenant são
   * aceitos como "Professor Convidado" (registro informativo, sem notificação
   * no MVP), então não há estado de "cadastrado/novo" a rastrear aqui.
   */
  professorEmail = '';
  linkRepositorio = '';
  readonly maxPalavrasChave = 4;
  palavrasChaveLista: string[] = [];
  novaPalavraChave = '';

  // Modelo do Projeto (GITHUB | JOGO)
  modeloProjeto = signal<TipoProjeto>('GITHUB');
  jogoArquivo: File | null = null;
  jogoArquivoId: string | null = null;
  jogoArquivoNomeOriginal: string | null = null;
  jogoArquivoTamanhoBytes: number | null = null;
  executaveisDisponiveis = signal<ExecutavelZipInfo[]>([]);
  executavelPrincipal = '';
  inspecionandoZip = signal(false);
  progressoUploadJogo = signal<number | null>(null);

  // Seção 3: Editor.js
  @ViewChild('editorjsContainer')
  private editorjsContainer?: ElementRef<HTMLDivElement>;
  private editor: EditorJS | null = null;
  private editorInicializacaoPendente = false;
  private editorFila: Promise<void> = Promise.resolve();
  editorData: OutputData | null = null;

  // Seção 4: Lista Dinâmica de Integrantes
  integrantes: IntegranteLocal[] = [
    { id: 1, nome: '', linkedin: '' },
    { id: 2, nome: '', linkedin: '' },
  ];

  // Estado do envio e feedbacks
  enviando = signal(false);
  enviadoComSucesso = signal(false);
  erroMensagem = signal<string | null>(null);

  /**
   * Modo edição (SPEC-exclusao-projetos §4.5): aberto por `/projeto-forms?id=...`,
   * carrega o devolvido e salva via PUT (ALTERACOES_SOLICITADAS -> REENVIADO).
   */
  readonly modoEdicao = signal(false);
  editandoId: string | null = null;

  ngOnInit() {
    this.carregarInstituicoes();

    // takeUntilDestroyed: a navegação (`atualizarQueryParamInstituicao`, merge)
    // reusa este componente sem destruí-lo, então take(1) perderia trocas de
    // `instituicaoId` vindas da URL depois do primeiro emit.
    this.route.queryParams
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        if (params['instituicaoId']) {
          this.instituicaoId = params['instituicaoId'];
          this.sincronizarInstituicaoSelecionada();
        }
        if (params['id']) {
          this.carregarParaEdicao(params['id']);
          return;
        }
        const modeloParam = (params['modelo'] || '').toUpperCase();
        if (modeloParam === 'GITHUB' || modeloParam === 'JOGO') {
          this.modeloProjeto.set(modeloParam as TipoProjeto);
        } else {
          this.router.navigate(['/selecionar-modelo'], {
            queryParams: params['instituicaoId'] ? { instituicaoId: params['instituicaoId'] } : {},
            replaceUrl: true,
          });
        }
      });
  }

  /**
   * Carrega o projeto devolvido para o formulário. Erro de permissão/inexistente
   * desiste do modo edição: o formulário volta a ser cadastro, em vez de travar
   * o aluno numa tela que nunca salvaria.
   */
  private carregarParaEdicao(id: string) {
    this.modoEdicao.set(true);
    this.erroMensagem.set(null);
    this.breadcrumbService.definirTrilha([
      { label: 'Início', url: '/' },
      { label: 'Meu Perfil', url: '/perfil' },
      { label: 'Editar Projeto' },
    ]);
    this.projetoService.obterProjetoPorId(id).subscribe({
      next: (projeto) => {
        this.preencherFormulario(projeto);
        if (projeto.titulo?.trim()) {
          this.breadcrumbService.definirRotuloAtual(`Editar: ${projeto.titulo.trim()}`);
        }
      },
      error: (err) => {
        console.error('Erro ao carregar projeto para edição:', err);
        this.modoEdicao.set(false);
        this.editandoId = null;
        this.erroMensagem.set(
          err?.status === 404
            ? 'Este projeto não está mais disponível para edição.'
            : 'Não foi possível carregar o projeto para edição. Tente novamente.',
        );
      },
    });
  }

  private preencherFormulario(p: ProjetoResponseModel) {
    this.editandoId = p.id;
    this.modeloProjeto.set(p.tipoProjeto === 'JOGO' ? 'JOGO' : 'GITHUB');
    this.jogoArquivoId = p.arquivoJogoId ?? null;
    this.jogoArquivoNomeOriginal = p.arquivoJogoNomeOriginal ?? null;
    this.jogoArquivoTamanhoBytes = p.arquivoJogoTamanhoBytes ?? null;
    this.executavelPrincipal = p.executavelPrincipal ?? '';
    if (this.executavelPrincipal) {
      this.executaveisDisponiveis.set([{ caminho: this.executavelPrincipal, auxiliar: false }]);
    }
    this.titulo = p.titulo ?? '';
    this.descricaoCurta = p.descricaoCurta ?? '';
    this.linkRepositorio = p.linkRepositorio ?? '';
    this.palavrasChaveLista = (p.palavrasChave ?? [])
      .map((item) => item.trim())
      .filter((item) => item.length > 0)
      .slice(0, this.maxPalavrasChave);
    this.novaPalavraChave = '';
    this.professorEmail = p.emailProfessorResponsavel ?? '';

    if (p.imagemCapaUrl) {
      this.imagemCapaUrl = p.imagemCapaUrl;
      this.capaPreview.set(this.urlImagemAbsoluta(p.imagemCapaUrl));
    }

    this.instituicaoId = p.instituicaoId ?? '';
    this.cursoId = p.cursoId ?? '';
    if (this.instituicoes().length > 0) {
      this.sincronizarInstituicaoSelecionada();
    }

    const integrantes = (p.integrantes ?? []).filter(
      (i) => i.nome && i.nome.trim().length > 0,
    );
    this.integrantes =
      integrantes.length > 0
        ? integrantes.map((i, idx) => ({
            id: idx + 1,
            nome: i.nome,
            linkedin: i.linkLinkedin ?? '',
          }))
        : [{ id: 1, nome: '', linkedin: '' }];

    if (p.conteudoEditorJs?.trim()) {
      try {
        this.editorData = JSON.parse(p.conteudoEditorJs);
      } catch {
        this.editorData = null;
      }
    }
  }

  /** Capa já salva: "/uploads/x" precisa do host da API no <img>. */
  private urlImagemAbsoluta(url: string): string {
    if (/^(https?:\/\/|data:|blob:)/i.test(url)) return url;
    if (url.startsWith('/uploads/')) return `${environment.apiUrl}${url}`;
    return url;
  }

  ngAfterViewInit() {
    this.tentarIniciarEditor();
  }

  ngAfterViewChecked() {
    if (this.editorInicializacaoPendente) {
      this.tentarIniciarEditor();
    }
  }

  ngOnDestroy() {
    this.editorInicializacaoPendente = false;
    this.encadearEditor(async () => {
      await this.sairDaSecaoDoEditor();
      this.editorData = null;
    });
  }

  // --- Carga de dados remotos ---
  private carregarInstituicoes() {
    this.carregandoInstituicoes.set(true);
    this.erroCarregarInstituicoes.set(false);
    this.projetoService.listarInstituicoes().subscribe({
      next: (dados) => {
        this.instituicoes.set((dados || []).filter((i) => i.ativo));
        this.carregandoInstituicoes.set(false);
        this.sincronizarInstituicaoSelecionada();
      },
      error: (err) => {
        this.instituicoes.set([]);
        this.carregandoInstituicoes.set(false);
        this.erroCarregarInstituicoes.set(true);
        console.warn('Não foi possível carregar instituições do backend:', err);
      },
    });
  }

  sincronizarInstituicaoSelecionada() {
    if (this.instituicaoId && this.instituicoes().length > 0) {
      const encontrada = this.instituicoes().find(
        (i) => i.id === this.instituicaoId,
      );
      if (encontrada) {
        this.instituicaoSelecionadaObjeto.set(encontrada);
        this.carregarCursos(encontrada.id);
      }
    }
  }

  carregarCursos(instituicaoId: string) {
    if (!instituicaoId) {
      this.cursosDaInstituicao.set([]);
      this.cursoId = '';
      return;
    }
    this.carregandoCursos.set(true);
    this.erroCarregarCursos.set(false);
    this.projetoService.listarCursosDaInstituicao(instituicaoId).subscribe({
      next: (cursos) => {
        this.cursosDaInstituicao.set(cursos || []);
        this.carregandoCursos.set(false);
        if (this.cursoId && !cursos.some((c) => c.id === this.cursoId)) {
          this.cursoId = '';
        }
      },
      error: (err) => {
        console.error('Erro ao carregar cursos da instituição:', err);
        this.cursosDaInstituicao.set([]);
        this.carregandoCursos.set(false);
        this.erroCarregarCursos.set(true);
      },
    });
  }

  getLogoUrl(codigoUnidade?: string): string {
    return codigoUnidade ? `/logos-fatec/${codigoUnidade}.png` : '';
  }

  // --- Autocomplete da Instituição (FATEC) ---
  onInstituicaoBusca(termo: string) {
    this.buscaInstituicao = termo;
    this.mostrarDropdownInstituicao.set(true);
    this.aplicarFiltroInstituicoes();
  }

  abrirDropdownInstituicao() {
    if (this.carregandoInstituicoes()) {
      return;
    }
    this.mostrarDropdownInstituicao.set(true);
    this.aplicarFiltroInstituicoes();
  }

  ocultarDropdownInstituicaoComDelay() {
    setTimeout(() => {
      this.mostrarDropdownInstituicao.set(false);
      this.instituicaoDestaque = -1;
    }, 200);
  }

  private aplicarFiltroInstituicoes() {
    const termo = this.normalizarTexto(this.buscaInstituicao);
    const todas = this.instituicoes();

    const encontradas = !termo
      ? todas
      : todas.filter(
          (inst) =>
            this.normalizarTexto(inst.nome).includes(termo) ||
            this.normalizarTexto(inst.cidade || '').includes(termo) ||
            this.normalizarTexto(inst.codigoUnidade || '').includes(termo) ||
            this.normalizarTexto(inst.endereco || '').includes(termo),
        );

    this.instituicoesEncontradas = encontradas.length;
    this.instituicoesFiltradas = encontradas.slice(0, this.limiteSugestoes);
    this.instituicaoDestaque = this.instituicoesFiltradas.length > 0 ? 0 : -1;
  }

  selecionarInstituicao(inst: InstituicaoOption) {
    this.instituicaoId = inst.id;
    this.instituicaoSelecionadaObjeto.set(inst);
    this.buscaInstituicao = '';
    this.instituicoesFiltradas = [];
    this.instituicoesEncontradas = 0;
    this.mostrarDropdownInstituicao.set(false);
    this.instituicaoDestaque = -1;
    this.atualizarQueryParamInstituicao(inst.id);
    this.carregarCursos(inst.id);
  }

  trocarInstituicao() {
    this.instituicaoId = '';
    this.instituicaoSelecionadaObjeto.set(null);
    this.cursoId = '';
    this.cursosDaInstituicao.set([]);
    this.buscaInstituicao = '';
    this.instituicoesFiltradas = [];
    this.instituicoesEncontradas = 0;
    this.mostrarDropdownInstituicao.set(false);
    this.instituicaoDestaque = -1;
    this.atualizarQueryParamInstituicao(null);
    setTimeout(() => this.inputInstituicao?.nativeElement.focus());
  }
  onInstituicaoKeydown(event: KeyboardEvent) {
    const total = this.instituicoesFiltradas.length;
    if (!this.mostrarDropdownInstituicao() || total === 0) {
      return;
    }

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.instituicaoDestaque = (this.instituicaoDestaque + 1) % total;
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.instituicaoDestaque =
          (this.instituicaoDestaque - 1 + total) % total;
        break;
      case 'Enter': {
        event.preventDefault();
        const alvo =
          this.instituicoesFiltradas[this.instituicaoDestaque] ??
          this.instituicoesFiltradas[0];
        if (alvo) {
          this.selecionarInstituicao(alvo);
        }
        break;
      }
      case 'Escape':
        this.mostrarDropdownInstituicao.set(false);
        this.instituicaoDestaque = -1;
        break;
    }
  }

  // Atualiza a URL sem recarregar, preservando os demais query params
  private atualizarQueryParamInstituicao(id: string | null) {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { instituicaoId: id },
      queryParamsHandling: 'merge',
    });
  }

  private normalizarTexto(texto: string): string {
    return (texto || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  // --- Inicialização do Editor.js ---
  // Criar, salvar e destruir o editor passa por uma fila serial: o template usa
  // @if na Seção 3, então o DOM do editor é destruído a cada troca de seção e a
  // instância precisa ser derrubada e recriada. Sem a fila, um "destroy"
  // atrasado poderia apagar um editor recém-criado.
  private encadearEditor(operacao: () => Promise<void>): Promise<void> {
    this.editorFila = this.editorFila.then(operacao).catch((err) => {
      console.error('Falha ao processar o Editor.js:', err);
    });
    return this.editorFila;
  }

  private solicitarInicializacaoEditor() {
    this.editorInicializacaoPendente = true;
    this.tentarIniciarEditor();
  }

  // Só inicializa quando o contêiner já existe na view (o @if pode ainda não ter
  // renderizado). Se não estiver pronto, a flag permanece e ngAfterViewChecked
  // tenta de novo no próximo ciclo de detecção.
  private tentarIniciarEditor() {
    if (
      !this.editorInicializacaoPendente ||
      this.editor ||
      !this.editorjsContainer
    ) {
      return;
    }
    this.editorInicializacaoPendente = false;
    this.encadearEditor(() => this.criarEditor());
  }

  private async criarEditor(): Promise<void> {
    const holder = this.editorjsContainer?.nativeElement;
    if (!holder || this.editor) {
      return;
    }

    try {
      const editor = new EditorJS({
        holder,
        placeholder:
          'Escreva a documentação do projeto ou insira imagens e blocos de código...',
        i18n: EDITORJS_I18N_PT_BR,
        tools: {
          header: {
            class: Header,
            config: {
              placeholder: 'Digite um cabeçalho...',
              levels: [2, 3, 4],
              defaultLevel: 2,
            },
          },
          list: {
            class: List,
            inlineToolbar: true,
          },
          code: {
            class: CodeTool,
            config: {
              placeholder: 'Cole o código do projeto aqui...',
            },
          },
          quote: {
            class: Quote,
            inlineToolbar: true,
            config: {
              quotePlaceholder: 'Digite uma citação ou destaque...',
              captionPlaceholder: 'Autor da citação',
            },
          },
          image: {
            class: ImageTool,
            config: {
              captionPlaceholder: 'Legenda da imagem',
              uploader: {
                uploadByFile: async (file: File) => {
                  const invalido = validarArquivoImagem(file);
                  if (invalido) {
                    throw new Error(invalido);
                  }
                  try {
                    const res = await firstValueFrom(
                      this.projetoService.uploadImagem(file),
                    );
                    const fullUrl = res.url.startsWith('http')
                      ? res.url
                      : `${environment.apiUrl}${res.url}`;
                    return {
                      success: 1,
                      file: {
                        url: fullUrl,
                      },
                    };
                  } catch (err) {
                    // Sem fallback base64 (item 22): `uploadByFile` é o uploader
                    // de blocos de imagem do Editor.js (único chamador — ver
                    // grep) e qualquer `data:image/...` embutido é barrado no
                    // submit por `temBase64Embutido`, então gerar base64 aqui
                    // seria caminho morto que só adia o erro para um 413 do
                    // nginx. Falha vira mensagem acionável na hora.
                    console.warn(
                      'Upload de imagem falhou (sem fallback base64):',
                      err,
                    );
                    throw new Error(
                      'Não foi possível enviar a imagem ao servidor. Use uma imagem menor (até 10MB) e tente de novo.',
                    );
                  }
                },
              },
            },
          },
        },
        data: this.editorData || undefined,
        onChange: async () => {
          if (this.editor) {
            this.editorData = await this.editor.save();
          }
        },
      });

      this.editor = editor;
      (window as any).__editorjs = editor;
      await editor.isReady;
    } catch (err) {
      this.destruirEditor();
      console.error('Erro ao inicializar Editor.js:', err);
    }
  }

  private async salvarConteudoEditor(): Promise<void> {
    if (!this.editor) {
      return;
    }
    try {
      this.editorData = await this.editor.save();
    } catch (err) {
      console.error('Erro ao salvar dados do Editor.js:', err);
    }
  }

  // Persiste o conteúdo antes de derrubar a instância, para que ele volte
  // preenchido ao reabrir a Seção 3.
  private async sairDaSecaoDoEditor(): Promise<void> {
    await this.salvarConteudoEditor();
    this.destruirEditor();
  }

  private destruirEditor() {
    if (!this.editor) {
      return;
    }
    if (typeof this.editor.destroy === 'function') {
      try {
        this.editor.destroy();
      } catch {
        // Ignora se o DOM já foi removido
      }
    }
    delete (window as any).__editorjs;
    this.editor = null;
  }

  // --- Capa do Projeto ---
  onCapaSelecionada(event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files[0]) {
      const arquivo = input.files[0];
      const invalido = validarArquivoImagem(arquivo);
      if (invalido) {
        this.capaArquivo = null;
        this.erroMensagem.set(invalido);
        input.value = '';
        return;
      }
      this.capaArquivo = arquivo;
      this.erroMensagem.set(null);

      const reader = new FileReader();
      reader.onload = () => {
        // signal.set() agenda o tick no zoneless — o preview aparece na hora,
        // sem precisar clicar na tela. O antigo `NgZone.run()` era no-op aqui.
        this.capaPreview.set(reader.result as string);
      };
      reader.readAsDataURL(arquivo);
    }
  }

  removerCapa(event?: Event) {
    if (event) event.stopPropagation();
    this.capaPreview.set(null);
    this.capaArquivo = null;
    this.imagemCapaUrl = null;
  }

  async onJogoSelecionado(event: Event) {
    const input = event.target as HTMLInputElement;
    if (!input.files || !input.files[0]) return;
    const arquivo = input.files[0];
    this.erroMensagem.set(null);

    if (!arquivo.name.toLowerCase().endsWith('.zip')) {
      this.erroMensagem.set('Envie um pacote compactado no formato .zip.');
      input.value = '';
      return;
    }
    if (arquivo.size > MAX_JOGO_ZIP_BYTES) {
      this.erroMensagem.set(
        `O arquivo de ${(arquivo.size / 1024 / 1024).toFixed(1)}MB excede o limite de 500MB.`,
      );
      input.value = '';
      return;
    }

    this.inspecionandoZip.set(true);
    try {
      const exes = await listarExecutaveisNoZip(arquivo);
      if (exes.length === 0) {
        this.erroMensagem.set('Nenhum arquivo executável (.exe) foi encontrado dentro deste .zip.');
        this.jogoArquivo = null;
        this.executaveisDisponiveis.set([]);
        this.executavelPrincipal = '';
        input.value = '';
        return;
      }
      this.jogoArquivo = arquivo;
      this.jogoArquivoId = null;
      this.jogoArquivoNomeOriginal = arquivo.name;
      this.jogoArquivoTamanhoBytes = arquivo.size;
      this.executaveisDisponiveis.set(exes);
      this.executavelPrincipal = exes[0].caminho;
    } catch (err: any) {
      this.erroMensagem.set(err?.message || 'Não foi possível ler o pacote .zip.');
      this.jogoArquivo = null;
      this.executaveisDisponiveis.set([]);
      this.executavelPrincipal = '';
      input.value = '';
    } finally {
      this.inspecionandoZip.set(false);
    }
  }

  removerJogoSelecionado() {
    this.jogoArquivo = null;
    this.jogoArquivoId = null;
    this.jogoArquivoNomeOriginal = null;
    this.jogoArquivoTamanhoBytes = null;
    this.executaveisDisponiveis.set([]);
    this.executavelPrincipal = '';
  }

  alterarModelo() {
    this.router.navigate(['/selecionar-modelo'], {
      queryParams: this.instituicaoId ? { instituicaoId: this.instituicaoId } : {},
    });
  }

  formatarTamanhoMB(bytes?: number | null): string {
    if (!bytes) return '0 MB';
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  // --- Palavras-chave (máximo 4, adição individual) ---
  adicionarPalavraChave() {
    const limpa = this.novaPalavraChave.trim();
    if (!limpa) {
      return;
    }
    if (this.palavrasChaveLista.length >= this.maxPalavrasChave) {
      this.erroMensagem.set(
        `O projeto pode ter no máximo ${this.maxPalavrasChave} palavras-chave.`,
      );
      return;
    }
    const jaExiste = this.palavrasChaveLista.some(
      (item) => item.toLowerCase() === limpa.toLowerCase(),
    );
    if (!jaExiste) {
      this.palavrasChaveLista.push(limpa);
    }
    this.novaPalavraChave = '';
  }

  removerPalavraChave(index: number) {
    if (index >= 0 && index < this.palavrasChaveLista.length) {
      this.palavrasChaveLista.splice(index, 1);
    }
  }

  onPalavraChaveKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.adicionarPalavraChave();
    }
  }

  // --- Integrantes Dinâmicos ---
  adicionarIntegrante() {
    const novoId =
      this.integrantes.reduce((max, item) => Math.max(max, item.id), 0) + 1;
    this.integrantes.push({
      id: novoId,
      nome: '',
      linkedin: '',
    });
  }

  removerIntegrante(index: number) {
    if (this.integrantes.length > 1) {
      this.integrantes.splice(index, 1);
    }
  }

  // --- Navegação entre Seções ---
  irParaSecao(secao: number) {
    this.trocarSecao(secao);
  }

  proximaSecao() {
    this.trocarSecao(this.secaoAtual + 1);
  }

  secaoAnterior() {
    this.trocarSecao(this.secaoAtual - 1);
  }

  /**
   * Enter em qualquer campo dispara o `ngSubmit` nativo do form — e aqui ele é
   * **engolido de propósito**: não avança de seção e não envia o projeto. O
   * envio só acontece pelo botão da última seção, que chama
   * `enviarParaAvaliacao()` diretamente.
   *
   * Decisão (revisão 2026-10-27): avançar sem validar levava o aluno para a
   * próxima seção com os obrigatórios da atual vazios (percebido na Seção 1).
   * Alinha o form a EXPERIENCE.md, estado "Enter sem consulta — não submete".
   */
  aoSubmeterForm() {
    // Intencionalmente vazio. Não "otimizar" para avançar de seção: ver doc acima.
  }

  /**
   * Tela de sucesso (item 5): o aluno já enviou o projeto e quer acompanhar
   * o andamento — o caminho natural é a aba "Meus projetos" do Perfil.
   */
  irParaMeusProjetos() {
    this.router.navigate(['/perfil']);
  }

  private trocarSecao(secao: number) {
    if (secao < 1 || secao > this.totalSecoes || secao === this.secaoAtual) {
      return;
    }

    if (this.secaoAtual === 3) {
      this.encadearEditor(() => this.sairDaSecaoDoEditor());
    }

    this.secaoAtual = secao;

    if (secao === 3) {
      this.solicitarInicializacaoEditor();
    }
  }

  // --- Submissão Final Integrada ---
  async enviarParaAvaliacao() {
    this.erroMensagem.set(null);

    // 1. Validações preliminares
    if (!this.titulo.trim()) {
      this.erroMensagem.set('Por favor, informe o título do projeto.');
      this.irParaSecao(1);
      return;
    }

    if (!this.descricaoCurta.trim()) {
      this.erroMensagem.set(
        'Por favor, informe uma descrição curta para o projeto.',
      );
      this.irParaSecao(1);
      return;
    }

    if (this.descricaoCurta.trim().length > 144) {
      this.erroMensagem.set(
        'A descrição curta não pode exceder 144 caracteres.',
      );
      this.irParaSecao(1);
      return;
    }

    if (!this.capaArquivo && !this.capaPreview() && !this.imagemCapaUrl) {
      this.erroMensagem.set('Selecione uma imagem de capa para o projeto.');
      this.irParaSecao(1);
      return;
    }

    if (!this.instituicaoId) {
      this.erroMensagem.set('Selecione a unidade FATEC responsável.');
      this.irParaSecao(2);
      return;
    }

    if (!this.cursoId) {
      this.erroMensagem.set('Selecione o curso do projeto.');
      this.irParaSecao(2);
      return;
    }

    if (!this.professorEmail.trim()) {
      this.erroMensagem.set(
        'Informe o e-mail do professor responsável pela validação acadêmica.',
      );
      this.irParaSecao(2);
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(this.professorEmail.trim())) {
      this.erroMensagem.set(
        'Informe um e-mail válido para o professor responsável.',
      );
      this.irParaSecao(2);
      return;
    }

    if (this.modeloProjeto() === 'JOGO') {
      if (!this.jogoArquivo && !this.jogoArquivoId) {
        this.erroMensagem.set('Selecione o arquivo compactado (.zip) do jogo na Seção 2.');
        this.irParaSecao(2);
        return;
      }
      if (!this.executavelPrincipal.trim()) {
        this.erroMensagem.set('Selecione qual é o arquivo executável principal (.exe) do jogo.');
        this.irParaSecao(2);
        return;
      }
    }

    const integrantesValidos = this.integrantes.filter(
      (i) => i.nome.trim().length > 0,
    );
    if (integrantesValidos.length === 0) {
      this.erroMensagem.set(
        'Informe ao menos um integrante com o nome completo preenchido.',
      );
      this.irParaSecao(4);
      return;
    }

    const urlContatoRegex = /^(https?:\/\/|www\.|linkedin\.com\/).+/i;
    for (const integrante of integrantesValidos) {
      const contato = integrante.linkedin.trim();
      if (contato && !emailRegex.test(contato) && !urlContatoRegex.test(contato)) {
        this.erroMensagem.set(
          `Informe um link do LinkedIn ou um e-mail válido para o integrante "${integrante.nome.trim()}".`,
        );
        this.irParaSecao(4);
        return;
      }
    }

    if (this.palavrasChaveLista.length > this.maxPalavrasChave) {
      this.erroMensagem.set(
        `O projeto pode ter no máximo ${this.maxPalavrasChave} palavras-chave.`,
      );
      this.irParaSecao(2);
      return;
    }

    // 2. Salvar conteúdo do Editor.js (aguarda qualquer teardown pendente)
    await this.encadearEditor(() => this.salvarConteudoEditor());

    this.enviando.set(true);

    try {
      // 3. Upload da capa se arquivo físico estiver pendente
      let capaFinalUrl = this.imagemCapaUrl;
      if (this.capaArquivo) {
        const invalido = validarArquivoImagem(this.capaArquivo);
        if (invalido) {
          this.enviando.set(false);
          this.erroMensagem.set(invalido);
          this.irParaSecao(1);
          return;
        }
        try {
          const uploadRes = await firstValueFrom(
            this.projetoService.uploadImagem(this.capaArquivo),
          );
          capaFinalUrl = uploadRes.url;
        } catch (uploadErr: any) {
          console.error('Falha no upload da capa:', uploadErr);
          // Nunca envia o preview base64 como imagemCapaUrl: ele infla o JSON
          // e o POST cai com 413. Só reaproveita URL que já veio do servidor.
          const jaEhUrl =
            (capaFinalUrl ?? '').startsWith('/') ||
            (capaFinalUrl ?? '').startsWith('http');
          if (!jaEhUrl) {
            this.enviando.set(false);
            const msgUpload =
              uploadErr?.error?.mensagem ||
              uploadErr?.error?.message ||
              'Não foi possível enviar a capa ao servidor. Use uma imagem até 10MB e tente de novo.';
            this.erroMensagem.set(msgUpload);
            this.irParaSecao(1);
            return;
          }
        }
      }

      // 3.5 Upload do pacote .zip do jogo (se modelo JOGO e novo arquivo selecionado)
      let arquivoJogoFinalId = this.jogoArquivoId;
      if (this.modeloProjeto() === 'JOGO' && this.jogoArquivo) {
        this.progressoUploadJogo.set(0);
        try {
          arquivoJogoFinalId = await new Promise<string>((resolve, reject) => {
            this.projetoService.uploadPacoteJogo(this.jogoArquivo!).subscribe({
              next: (event) => {
                if (event.type === HttpEventType.UploadProgress && event.total) {
                  this.progressoUploadJogo.set(Math.round((100 * event.loaded) / event.total));
                } else if (event.type === HttpEventType.Response && event.body) {
                  resolve(event.body.arquivoJogoId);
                }
              },
              error: (err) => reject(err),
            });
          });
          this.jogoArquivoId = arquivoJogoFinalId;
        } catch (jogoErr: any) {
          this.progressoUploadJogo.set(null);
          this.enviando.set(false);
          const msgJogo =
            jogoErr?.error?.mensagem ||
            jogoErr?.error?.message ||
            'Falha ao enviar o arquivo .zip do jogo. Verifique o tamanho (máx. 500MB) e tente novamente.';
          this.erroMensagem.set(msgJogo);
          this.irParaSecao(2);
          return;
        } finally {
          this.progressoUploadJogo.set(null);
        }
      }

      // 4. Tratamento das palavras-chave
      const palavrasChave = [...this.palavrasChaveLista];

      // 5. Montagem do Payload
      const payload: ProjetoCreatePayload = {
        titulo: this.titulo.trim(),
        descricaoCurta: this.descricaoCurta.trim(),
        conteudoEditorJs: this.editorData
          ? JSON.stringify(this.editorData)
          : '',
        linkRepositorio: this.linkRepositorio.trim() || undefined,
        tipoProjeto: this.modeloProjeto(),
        arquivoJogoId: this.modeloProjeto() === 'JOGO' ? (arquivoJogoFinalId ?? undefined) : undefined,
        executavelPrincipal: this.modeloProjeto() === 'JOGO' ? this.executavelPrincipal.trim() : undefined,
        imagemCapaUrl: capaFinalUrl || undefined,
        palavrasChave,
        anoPublicado: new Date().getFullYear(),
        instituicaoId: this.instituicaoId,
        cursoId: this.cursoId,
        emailProfessorResponsavel: this.professorEmail.trim().toLowerCase(),
        integrantes: integrantesValidos.map((i) => ({
          nome: i.nome.trim(),
          linkLinkedin: i.linkedin.trim() || undefined,
        })),
      };

      // 6. Guarda de tamanho: barra antes do 413 do nginx com mensagem acionável.
      // Mede em bytes UTF-8 (não em UTF-16 `.length`): acentos/emoji contam
      // mais de 1 byte no fio e o limite do nginx é em bytes.
      const tamanhoPayload = new TextEncoder().encode(
        JSON.stringify(payload),
      ).length;
      const temBase64Embutido =
        (payload.conteudoEditorJs ?? '').includes('data:image') ||
        (payload.imagemCapaUrl ?? '').startsWith('data:');
      if (temBase64Embutido || tamanhoPayload > MAX_PAYLOAD_BYTES) {
        this.enviando.set(false);
        this.erroMensagem.set(
          temBase64Embutido
            ? 'Há imagens embutidas no conteúdo (não enviadas ao servidor). Remova-as e reinsira por upload, com arquivos até 10MB.'
            : `Projeto muito grande (${(tamanhoPayload / 1024 / 1024).toFixed(1)}MB). Reduza as imagens (até 10MB cada) e tente de novo.`,
        );
        return;
      }

      // 7. Chamada de criação/edição do projeto (PUT só existe em modo edição)
      const projetoSalvo = this.editandoId
        ? await firstValueFrom(
            this.projetoService.atualizarProjeto(this.editandoId, payload),
          )
        : await firstValueFrom(
            this.projetoService.criarProjeto(payload),
          );
      console.log(
        this.editandoId
          ? 'Projeto reenviado com sucesso:'
          : 'Projeto submetido com sucesso:',
        projetoSalvo,
      );

      this.enviando.set(false);
      this.enviadoComSucesso.set(true);
    } catch (err: any) {
      console.error('Erro ao submeter projeto para avaliação:', err);
      this.enviando.set(false);
      if (err?.status === 413) {
        this.erroMensagem.set(
          'Projeto muito grande para o servidor (limite 10MB por imagem). Comprima as imagens e tente de novo.',
        );
        return;
      }
      const msgErro =
        err?.error?.mensagem ||
        err?.error?.message ||
        'Não foi possível enviar o projeto para avaliação. Verifique sua conexão e tente novamente.';
      this.erroMensagem.set(
        typeof msgErro === 'string' && msgErro.trim().startsWith('<')
          ? 'O servidor recusou o envio pelo tamanho. Comprima as imagens (até 10MB) e tente de novo.'
          : msgErro,
      );
    }
  }

  limparErro(): void {
    this.erroMensagem.set(null);
  }

  resetarFormulario() {
    this.editorInicializacaoPendente = false;
    this.encadearEditor(async () => {
      await this.sairDaSecaoDoEditor();
      this.editorData = null;
    });
    this.enviadoComSucesso.set(false);
    this.enviando.set(false);
    this.erroMensagem.set(null);
    // Volta ao modo cadastro: o próximo envio usa POST /projetos.
    this.modoEdicao.set(false);
    this.editandoId = null;
    this.secaoAtual = 1;
    this.titulo = '';
    this.descricaoCurta = '';
    this.capaArquivo = null;
    this.capaPreview.set(null);
    this.imagemCapaUrl = null;
    this.instituicaoId = '';
    this.instituicaoSelecionadaObjeto.set(null);
    this.buscaInstituicao = '';
    this.instituicoesFiltradas = [];
    this.instituicoesEncontradas = 0;
    this.mostrarDropdownInstituicao.set(false);
    this.instituicaoDestaque = -1;
    this.professorEmail = '';
    this.linkRepositorio = '';
    this.palavrasChaveLista = [];
    this.novaPalavraChave = '';
    this.integrantes = [
      { id: 1, nome: '', linkedin: '' },
      { id: 2, nome: '', linkedin: '' },
    ];
  }
}
