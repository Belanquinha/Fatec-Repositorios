import {
  Component,
  HostListener,
  ElementRef,
  ViewChild,
  OnInit,
  OnDestroy,
  computed,
  effect,
  signal,
  inject,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Router, NavigationEnd } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { ThemeService } from '../../../core/theme/theme.service';
import { UsuarioLogado } from '../../../core/auth/models/usuario-logado';
import { NotificacaoService } from '../../../core/services/notificacao.service';
import { NotificacaoItem, TipoNotificacao } from '../../../core/models/notificacao.model';
import { filter } from 'rxjs/operators';
import { Subscription } from 'rxjs';

@Component({
  selector: 'app-header',
  imports: [CommonModule, RouterModule],
  templateUrl: './header.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './header.css',
})
export class Header implements OnInit, OnDestroy {
  estadoDoMenuAberto = false;
  isHovered = false;
  logado = signal(false);
  isAdmin = signal(false);
  usuario = signal<UsuarioLogado | null>(null);
  estaNaTelaInicial = signal(true);
  private sessaoInicializada = false;
  private readonly themeService = inject(ThemeService);
  private readonly notificacaoService = inject(NotificacaoService, { optional: true });
  modoEscuro = this.themeService.modoEscuro;
  private routerSubscription!: Subscription;
  private pollingNotificacoesId: ReturnType<typeof setInterval> | null = null;
  private notificacoesSub?: Subscription;

  notificacoesAbertas = signal(false);
  notificacoes = signal<NotificacaoItem[]>([]);
  naoLidas = signal(0);
  carregandoNotificacoes = signal(false);
  erroNotificacoes = signal<string | null>(null);

  badgeNaoLidas = computed(() => {
    const total = this.naoLidas();
    return total > 9 ? '9+' : String(total);
  });

  primeiroNome = computed(() => {
    const nome = this.usuario()?.nome;
    if (!nome) return '';
    const primeiro = nome.split(' ')[0];
    return primeiro.charAt(0).toUpperCase() + primeiro.slice(1).toLowerCase();
  });

  podeSubmeter = computed(
    () => this.usuario()?.role === 'ALUNO' || this.usuario()?.role === 'PROFESSOR',
  );

  @ViewChild('menuNav') menuNav!: ElementRef<HTMLElement>;
  @ViewChild('painelNotificacoes') painelNotificacoes?: ElementRef<HTMLElement>;
  private ultimoFocoAntesDoMenu: HTMLElement | null = null;
  private overflowAnteriorDoBody: string | null = null;

  constructor(
    private elementRef: ElementRef,
    private authService: AuthService,
    private router: Router,
  ) {
    if (this.authService.usuarioAtual) {
      effect(() => {
        const atual = this.authService.usuarioAtual();
        if (!this.sessaoInicializada && atual === null) {
          return;
        }
        const estavaLogado = this.logado();
        this.usuario.set(atual);
        this.logado.set(atual !== null);
        this.isAdmin.set(this.authService.isAdmin());
        if (atual !== null && !estavaLogado) {
          this.iniciarNotificacoes();
        } else if (atual === null) {
          this.limparNotificacoes();
        }
      });
    }
  }

  ngOnInit(): void {
    this.estaNaTelaInicial.set(this.ehTelaInicial(this.router.url));
    this.iniciarSessao();
    this.routerSubscription = this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      .subscribe((event) => {
        this.estaNaTelaInicial.set(this.ehTelaInicial(event.urlAfterRedirects || event.url));
        this.fecharMenu();
        this.fecharNotificacoes();
        if (this.sessaoInicializada) {
          void this.carregarUsuario();
        }
      });
  }

  private ehTelaInicial(url: string): boolean {
    const caminho = (url || '/').split(/[?#]/)[0].replace(/\/+$/, '') || '/';
    return caminho === '/' || caminho === '/catalogo-publico';
  }

  ngOnDestroy(): void {
    if (this.routerSubscription) {
      this.routerSubscription.unsubscribe();
    }
    this.pararPollingNotificacoes();
    this.notificacoesSub?.unsubscribe();
    if (
      typeof document !== 'undefined' &&
      this.overflowAnteriorDoBody !== null
    ) {
      document.body.style.overflow = this.overflowAnteriorDoBody;
      this.overflowAnteriorDoBody = null;
    }
  }

  private async iniciarSessao(): Promise<void> {
    try {
      await this.authService.quandoPronto();
    } catch (erro) {
      console.error('Erro ao inicializar o login da Microsoft: ', erro);
      return;
    }
    this.sessaoInicializada = true;
    await this.carregarUsuario();
  }

  private async carregarUsuario(): Promise<void> {
    const usuarioAtual = await this.authService.obterUsuarioLogado();
    this.usuario.set(usuarioAtual);
    this.logado.set(usuarioAtual !== null);
    this.isAdmin.set(this.authService.isAdmin());
    if (usuarioAtual !== null) {
      this.iniciarNotificacoes();
    } else {
      this.limparNotificacoes();
    }
  }

  private iniciarNotificacoes(): void {
    if (!this.notificacaoService) return;
    this.carregarNotificacoes(false);
    if (this.pollingNotificacoesId === null && typeof window !== 'undefined') {
      this.pollingNotificacoesId = setInterval(() => {
        if (this.logado()) {
          this.carregarNotificacoes(false);
        }
      }, 60_000);
    }
  }

  private pararPollingNotificacoes(): void {
    if (this.pollingNotificacoesId !== null) {
      clearInterval(this.pollingNotificacoesId);
      this.pollingNotificacoesId = null;
    }
  }

  private limparNotificacoes(): void {
    this.pararPollingNotificacoes();
    this.notificacoesSub?.unsubscribe();
    this.notificacoesAbertas.set(false);
    this.notificacoes.set([]);
    this.naoLidas.set(0);
    this.erroNotificacoes.set(null);
  }

  carregarNotificacoes(mostrarCarregamento = true): void {
    if (!this.notificacaoService || !this.logado()) return;
    if (mostrarCarregamento) {
      this.carregandoNotificacoes.set(true);
    }
    this.erroNotificacoes.set(null);
    this.notificacoesSub?.unsubscribe();
    this.notificacoesSub = this.notificacaoService.listar().subscribe({
      next: (resumo) => {
        this.notificacoes.set(resumo.itens ?? []);
        this.naoLidas.set(resumo.naoLidas ?? 0);
        this.carregandoNotificacoes.set(false);
      },
      error: () => {
        this.carregandoNotificacoes.set(false);
        if (this.notificacoesAbertas()) {
          this.erroNotificacoes.set('Não foi possível carregar as notificações.');
        }
      },
    });
  }

  alternarNotificacoes(): void {
    const abrir = !this.notificacoesAbertas();
    if (abrir) {
      this.fecharMenu();
      this.notificacoesAbertas.set(true);
      this.carregarNotificacoes(this.notificacoes().length === 0);
    } else {
      this.fecharNotificacoes();
    }
  }

  fecharNotificacoes(): void {
    if (this.notificacoesAbertas()) {
      this.notificacoesAbertas.set(false);
    }
  }

  abrirNotificacao(item: NotificacaoItem): void {
    if (!item.lida && this.notificacaoService) {
      this.notificacoes.update((lista) =>
        lista.map((n) => (n.id === item.id ? { ...n, lida: true } : n)),
      );
      this.naoLidas.update((n) => Math.max(0, n - 1));
      this.notificacaoService.marcarComoLida(item.id).subscribe({
        error: () => this.carregarNotificacoes(false),
      });
    }
    this.fecharNotificacoes();
    if (item.projetoId) {
      void this.router.navigate(['/ver-projeto', item.projetoId]);
    } else {
      void this.router.navigate(['/perfil']);
    }
  }

  marcarTodasComoLidas(): void {
    if (!this.notificacaoService || this.naoLidas() === 0) return;
    this.notificacoes.update((lista) => lista.map((n) => ({ ...n, lida: true })));
    this.naoLidas.set(0);
    this.notificacaoService.marcarTodasComoLidas().subscribe({
      error: () => this.carregarNotificacoes(false),
    });
  }

  iconeNotificacao(tipo: TipoNotificacao): string {
    switch (tipo) {
      case 'PROJETO_APROVADO':
        return 'check_circle';
      case 'PROJETO_DEVOLVIDO':
        return 'edit_note';
      case 'PROJETO_REJEITADO':
        return 'cancel';
      case 'PROJETO_REENVIADO':
        return 'published_with_changes';
      default:
        return 'assignment';
    }
  }

  classeIconeNotificacao(tipo: TipoNotificacao): string {
    switch (tipo) {
      case 'PROJETO_APROVADO':
        return 'text-verde-600 dark:text-verde-400';
      case 'PROJETO_DEVOLVIDO':
        return 'text-amarelo-700 dark:text-amarelo-400';
      case 'PROJETO_REJEITADO':
        return 'text-vermelho-500 dark:text-vermelho-300';
      default:
        return 'text-azul-500 dark:text-azul-300';
    }
  }

  tempoRelativo(dataIso: string): string {
    const data = new Date(dataIso);
    if (Number.isNaN(data.getTime())) return '';
    const diffSeg = Math.max(0, Math.floor((Date.now() - data.getTime()) / 1000));
    if (diffSeg < 60) return 'agora';
    const diffMin = Math.floor(diffSeg / 60);
    if (diffMin < 60) return `há ${diffMin} min`;
    const diffHoras = Math.floor(diffMin / 60);
    if (diffHoras < 24) return `há ${diffHoras} h`;
    const diffDias = Math.floor(diffHoras / 24);
    if (diffDias < 7) return diffDias === 1 ? 'há 1 dia' : `há ${diffDias} dias`;
    return data.toLocaleDateString('pt-BR');
  }

  mudarMenu(): void {
    this.estadoDoMenuAberto = !this.estadoDoMenuAberto;
    if (this.estadoDoMenuAberto) {
      if (
        typeof document !== 'undefined' &&
        document.activeElement instanceof HTMLElement
      ) {
        this.ultimoFocoAntesDoMenu = document.activeElement;
      }
      this.aplicarTravaDeRolagem();
      queueMicrotask(() => this.menuNav?.nativeElement.focus());
    } else {
      this.aplicarTravaDeRolagem();
      this.restaurarFoco();
    }
  }

  alternarTema(): void {
    this.themeService.alternar();
  }

  logout(): void {
    this.fecharMenu();
    this.limparNotificacoes();
    Promise.resolve(this.authService.logout()).catch((erro) => {
      console.error('Erro ao encerrar a sessão: ', erro);
    });
  }

  fecharMenu(): void {
    if (!this.estadoDoMenuAberto) return;
    this.estadoDoMenuAberto = false;
    this.aplicarTravaDeRolagem();
    this.restaurarFoco();
  }

  private restaurarFoco(): void {
    const alvo = this.ultimoFocoAntesDoMenu;
    this.ultimoFocoAntesDoMenu = null;
    if (alvo && typeof document !== 'undefined' && document.contains(alvo)) {
      alvo.focus();
    }
  }

  private aplicarTravaDeRolagem(): void {
    if (typeof document === 'undefined') return;
    if (this.estadoDoMenuAberto) {
      if (this.overflowAnteriorDoBody === null) {
        this.overflowAnteriorDoBody = document.body.style.overflow;
      }
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = this.overflowAnteriorDoBody ?? '';
      this.overflowAnteriorDoBody = null;
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.fecharMenu();
    this.fecharNotificacoes();
  }

  @HostListener('document:click', ['$event'])
  onClickOutside(event: MouseEvent): void {
    const target = event.target as HTMLElement;

    if (this.notificacoesAbertas()) {
      const clicouNoBotao = !!target.closest('[data-notificacoes-toggle]');
      const clicouNoPainel = !!this.painelNotificacoes?.nativeElement.contains(target);
      if (!clicouNoBotao && !clicouNoPainel) {
        this.fecharNotificacoes();
      }
    }

    if (!this.estadoDoMenuAberto) return;

    if (target.closest('[data-menu-toggle]')) return;
    if (this.menuNav?.nativeElement.contains(target)) return;

    this.fecharMenu();
  }
}
