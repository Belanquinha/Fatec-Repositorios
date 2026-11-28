import { Injectable, computed, inject, signal } from '@angular/core';
import { ActivatedRouteSnapshot, NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

export interface BreadcrumbItem {
  label: string;
  url?: string;
}

@Injectable({
  providedIn: 'root',
})
export class BreadcrumbService {
  private readonly router = inject(Router);

  private readonly itensRota = signal<BreadcrumbItem[]>([]);
  private readonly trilhaCustomizada = signal<BreadcrumbItem[] | null>(null);
  private readonly rotuloAtualCustomizado = signal<string | null>(null);

  readonly itens = computed<BreadcrumbItem[]>(() => {
    const custom = this.trilhaCustomizada();
    const base = custom ?? this.itensRota();
    if (base.length === 0) {
      return [];
    }

    const rotuloAtual = this.rotuloAtualCustomizado()?.trim();
    if (!rotuloAtual) {
      return base;
    }

    return base.map((item, idx) =>
      idx === base.length - 1 ? { ...item, label: rotuloAtual } : item,
    );
  });

  readonly visivel = computed(() => this.itens().length > 0);

  constructor() {
    this.atualizarDaRotaAtual();
    this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      .subscribe(() => {
        this.trilhaCustomizada.set(null);
        this.rotuloAtualCustomizado.set(null);
        this.atualizarDaRotaAtual();
      });
  }

  /**
   * Atualiza o rótulo do último item da trilha atual (ex.: título do projeto,
   * nome da instituição ou nome do usuário). Resetado automaticamente ao trocar de rota.
   */
  definirRotuloAtual(rotulo: string | null | undefined): void {
    const limpo = rotulo?.trim() ?? '';
    this.rotuloAtualCustomizado.set(limpo.length > 0 ? limpo : null);
  }

  /**
   * Substitui toda a trilha da rota atual (útil quando a hierarquia depende de
   * query params, como modo edição vs. cadastro ou modo avaliação).
   */
  definirTrilha(itens: BreadcrumbItem[]): void {
    this.rotuloAtualCustomizado.set(null);
    this.trilhaCustomizada.set(itens);
  }

  private atualizarDaRotaAtual(): void {
    const folha = this.obterRotaFolha(this.router.routerState.snapshot.root);
    const configuracao = folha.data?.['breadcrumb'] as BreadcrumbItem[] | undefined;
    this.itensRota.set(Array.isArray(configuracao) ? configuracao : []);
  }

  private obterRotaFolha(snapshot: ActivatedRouteSnapshot): ActivatedRouteSnapshot {
    let atual = snapshot;
    while (atual.firstChild) {
      atual = atual.firstChild;
    }
    return atual;
  }
}
