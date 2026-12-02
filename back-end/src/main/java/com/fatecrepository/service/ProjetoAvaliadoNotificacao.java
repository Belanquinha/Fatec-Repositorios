package com.fatecrepository.service;

import com.fatecrepository.model.ProjetoEstado;

import java.util.UUID;

/**
 * Dados mínimos do projeto para notificar o autor por e-mail sobre a avaliação
 * (aprovado, devolvido para alterações ou recusado). Carrega valores já resolvidos
 * para rodar pós-commit e assincronamente fora da sessão JPA.
 */
public record ProjetoAvaliadoNotificacao(
    UUID projetoId,
    String titulo,
    String nomeInstituicao,
    String emailAutor,
    String nomeAutor,
    String nomeProfessor,
    ProjetoEstado resultado,
    String motivo,
    boolean estavaAprovado
) {
    public ProjetoAvaliadoNotificacao(
        UUID projetoId,
        String titulo,
        String nomeInstituicao,
        String emailAutor,
        String nomeAutor,
        String nomeProfessor,
        ProjetoEstado resultado,
        String motivo
    ) {
        this(projetoId, titulo, nomeInstituicao, emailAutor, nomeAutor, nomeProfessor, resultado, motivo, false);
    }
}
