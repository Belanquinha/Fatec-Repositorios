import { Routes } from '@angular/router';
import { CatalogoPublico } from './features/catalogo-publico/catalogo-publico';
import { UploadProjeto } from './features/upload-projeto/upload-projeto';
import { SelecionarModelo } from './features/selecionar-modelo/selecionar-modelo';
import { VerProjeto } from './features/ver-projeto/ver-projeto';
import { Perfil } from './features/perfil/perfil';
import { Autenticacao } from './features/autenticacao/autenticacao';
import { Instituicoes } from './features/instituicoes/instituicoes';
import { PerfilInstituicao } from './features/perfil-instituicao/perfil-instituicao';
import { PerfilPublico } from './features/perfil-publico/perfil-publico';
import { Configuracoes } from './features/configuracoes/configuracoes';
import { authGuard } from './core/auth/auth.guard';
import { submissaoGuard } from './core/auth/submissao.guard';
import { visitanteGuard } from './core/auth/visitante.guard';

export const routes: Routes = [
    { path: '', component: CatalogoPublico, pathMatch: 'full' },
    { path: 'catalogo-publico', component: CatalogoPublico },
    {
        path: 'instituicoes',
        component: Instituicoes,
        data: {
            breadcrumb: [
                { label: 'Início', url: '/' },
                { label: 'Instituições' },
            ],
        },
    },
    {
        path: 'instituicoes/:id',
        component: PerfilInstituicao,
        data: {
            breadcrumb: [
                { label: 'Início', url: '/' },
                { label: 'Instituições', url: '/instituicoes' },
                { label: 'Instituição' },
            ],
        },
    },
    {
        path: 'usuarios/:id',
        component: PerfilPublico,
        data: {
            breadcrumb: [
                { label: 'Início', url: '/' },
                { label: 'Perfil público' },
            ],
        },
    },
    { path: 'entrar', component: Autenticacao, canActivate: [visitanteGuard] },
    { path: 'login', redirectTo: 'entrar', pathMatch: 'full' },
    { path: 'entra', redirectTo: 'entrar', pathMatch: 'full' },
    // Detalhe fica público: o catálogo (visitante) linka para projetos aprovados.
    // Projeto pendente/rejeitado só abre para o autor ou o professor responsável
    // — quem decide isso é o back-end (GET /projetos/{id} devolve 404 para quem
    // não pode ver).
    {
        path: 'ver-projeto/:id',
        component: VerProjeto,
        data: {
            breadcrumb: [
                { label: 'Início', url: '/' },
                { label: 'Projeto' },
            ],
        },
    },
    { path: 'ver-projeto', redirectTo: 'catalogo-publico', pathMatch: 'full' },
    {
        path: 'selecionar-modelo',
        component: SelecionarModelo,
        canActivate: [authGuard, submissaoGuard],
        data: {
            breadcrumb: [
                { label: 'Início', url: '/' },
                { label: 'Meu Perfil', url: '/perfil' },
                { label: 'Selecionar Modelo' },
            ],
        },
    },
    {
        path: 'projeto-forms',
        component: UploadProjeto,
        canActivate: [authGuard, submissaoGuard],
        data: {
            breadcrumb: [
                { label: 'Início', url: '/' },
                { label: 'Meu Perfil', url: '/perfil' },
                { label: 'Selecionar Modelo', url: '/selecionar-modelo' },
                { label: 'Novo Projeto' },
            ],
        },
    },
    {
        path: 'perfil',
        component: Perfil,
        canActivate: [authGuard],
        data: {
            breadcrumb: [
                { label: 'Início', url: '/' },
                { label: 'Meu Perfil' },
            ],
        },
    },
    // Preview estático do layout de Configurações (mock autônomo em iframe).
    // Fica público de propósito: o drawer lista a tela para visitante também e
    // o mock não expõe dados de conta.
    {
        path: 'configuracoes',
        component: Configuracoes,
        data: {
            breadcrumb: [
                { label: 'Início', url: '/' },
                { label: 'Configurações' },
            ],
        },
    },
    { path: '**', redirectTo: '' },
];
