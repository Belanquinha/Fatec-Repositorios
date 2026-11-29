import {
  Component,
  OnInit,
  computed,
  inject,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { ProjetoService } from '../../core/services/projeto.service';
import { BreadcrumbService } from '../../core/services/breadcrumb.service';
import { PerfilInstituicaoModel } from '../../core/models/projeto.model';
import { CardProjeto } from '../../shared/components/card-projeto/card-projeto';

@Component({
  selector: 'app-perfil-instituicao',
  standalone: true,
  imports: [CommonModule, RouterModule, CardProjeto],
  templateUrl: './perfil-instituicao.html',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class PerfilInstituicao implements OnInit {
  private route = inject(ActivatedRoute);
  private projetoService = inject(ProjetoService);
  private breadcrumbService = inject(BreadcrumbService);

  readonly itensPorPagina = 12;

  instituicaoId = signal<string | null>(null);
  perfil = signal<PerfilInstituicaoModel | null>(null);
  cursoFiltroId = signal<string | null>(null);
  paginaAtual = signal<number>(0);
  carregando = signal<boolean>(true);
  carregandoProjetos = signal<boolean>(false);
  erro = signal<string | null>(null);

  projetosFiltrados = computed(() => this.perfil()?.projetos ?? []);

  totalProjetos = computed(
    () => this.perfil()?.totalProjetos ?? this.projetosFiltrados().length
  );

  totalPaginas = computed(
    () => this.perfil()?.totalPaginas ?? (this.totalProjetos() > 0 ? 1 : 0)
  );

  totalProjetosInstituicao = computed(
    () => this.perfil()?.totalProjetosInstituicao ?? this.totalProjetos()
  );

  paginasVisiveis = computed(() =>
    Array.from({ length: this.totalPaginas() }, (_, i) => i)
  );

  ngOnInit(): void {
    this.route.paramMap.subscribe((params) => {
      const id = params.get('id');
      if (id) {
        this.instituicaoId.set(id);
        this.cursoFiltroId.set(null);
        this.paginaAtual.set(0);
        this.carregarPerfil(id, 0, null, true);
      } else {
        this.erro.set('Identificador da instituição não fornecido.');
        this.carregando.set(false);
      }
    });
  }

  carregarPerfil(
    id: string,
    page = 0,
    cursoId: string | null = null,
    cargaInicial = false
  ): void {
    if (cargaInicial) {
      this.carregando.set(true);
    } else {
      this.carregandoProjetos.set(true);
    }
    this.erro.set(null);

    this.projetoService
      .obterPerfilInstituicao(id, page, this.itensPorPagina, cursoId)
      .subscribe({
        next: (dados) => {
          this.perfil.set(dados);
          this.paginaAtual.set(dados.paginaAtual ?? page);
          this.carregando.set(false);
          this.carregandoProjetos.set(false);
          this.breadcrumbService.definirRotuloAtual(dados.nome);
        },
        error: () => {
          this.erro.set('Instituição não encontrada ou erro ao carregar os dados.');
          this.carregando.set(false);
          this.carregandoProjetos.set(false);
        },
      });
  }

  filtrarPorCurso(cursoId: string | null): void {
    const id = this.instituicaoId();
    if (!id) return;
    if (this.cursoFiltroId() === cursoId && this.paginaAtual() === 0) return;

    this.cursoFiltroId.set(cursoId);
    this.paginaAtual.set(0);
    this.carregarPerfil(id, 0, cursoId, false);
  }

  irParaPagina(pagina: number): void {
    const id = this.instituicaoId();
    if (!id) return;
    const maxPagina = Math.max(0, this.totalPaginas() - 1);
    const alvo = Math.min(Math.max(0, pagina), maxPagina);
    if (alvo === this.paginaAtual()) return;

    this.paginaAtual.set(alvo);
    this.carregarPerfil(id, alvo, this.cursoFiltroId(), false);
  }
}
