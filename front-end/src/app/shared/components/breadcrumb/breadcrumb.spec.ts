import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { describe, it, expect, beforeEach } from 'vitest';
import { Breadcrumb } from './breadcrumb';
import { BreadcrumbService } from '../../../core/services/breadcrumb.service';

@Component({ standalone: true, template: '' })
class PaginaDummy {}

describe('Breadcrumb', () => {
  let fixture: ComponentFixture<Breadcrumb>;
  let router: Router;
  let service: BreadcrumbService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Breadcrumb],
      providers: [
        provideRouter([
          { path: '', component: PaginaDummy },
          { path: 'entrar', component: PaginaDummy },
          {
            path: 'instituicoes',
            component: PaginaDummy,
            data: {
              breadcrumb: [{ label: 'Início', url: '/' }, { label: 'Instituições' }],
            },
          },
          {
            path: 'instituicoes/:id',
            component: PaginaDummy,
            data: {
              breadcrumb: [
                { label: 'Início', url: '/' },
                { label: 'Instituições', url: '/instituicoes' },
                { label: 'Instituição' },
              ],
            },
          },
        ]),
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    service = TestBed.inject(BreadcrumbService);
    fixture = TestBed.createComponent(Breadcrumb);
    fixture.detectChanges();
  });

  it('fica oculto na home e em /entrar', async () => {
    await router.navigateByUrl('/');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="breadcrumb-nav"]')).toBeNull();

    await router.navigateByUrl('/entrar');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="breadcrumb-nav"]')).toBeNull();
  });

  it('renderiza trilha estática com links e item atual', async () => {
    await router.navigateByUrl('/instituicoes');
    fixture.detectChanges();

    const nav = fixture.nativeElement.querySelector('[data-testid="breadcrumb-nav"]') as HTMLElement;
    expect(nav).toBeTruthy();

    const links = nav.querySelectorAll('a');
    expect(links.length).toBe(1);
    expect(links[0].textContent).toContain('Início');

    const atual = nav.querySelector('[aria-current="page"]') as HTMLElement;
    expect(atual.textContent).toContain('Instituições');
  });

  it('atualiza dinamicamente o rótulo atual e reseta ao trocar de rota', async () => {
    await router.navigateByUrl('/instituicoes/fatec-1');
    service.definirRotuloAtual('Fatec Jundiaí');
    fixture.detectChanges();

    const atual = fixture.nativeElement.querySelector('[aria-current="page"]') as HTMLElement;
    expect(atual.textContent).toContain('Fatec Jundiaí');

    await router.navigateByUrl('/instituicoes');
    fixture.detectChanges();

    const novoAtual = fixture.nativeElement.querySelector('[aria-current="page"]') as HTMLElement;
    expect(novoAtual.textContent).toContain('Instituições');
  });

  it('permite sobrescrever toda a trilha via definirTrilha', async () => {
    await router.navigateByUrl('/instituicoes');
    service.definirTrilha([
      { label: 'Início', url: '/' },
      { label: 'Meu Perfil', url: '/perfil' },
      { label: 'Editar Projeto' },
    ]);
    fixture.detectChanges();

    const links = fixture.nativeElement.querySelectorAll('a');
    expect(links.length).toBe(2);
    expect(links[1].textContent).toContain('Meu Perfil');

    const atual = fixture.nativeElement.querySelector('[aria-current="page"]') as HTMLElement;
    expect(atual.textContent).toContain('Editar Projeto');
  });
});
