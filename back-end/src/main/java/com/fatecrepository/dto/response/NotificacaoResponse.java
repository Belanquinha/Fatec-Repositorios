package com.fatecrepository.dto.response;

import com.fatecrepository.model.Notificacao;
import com.fatecrepository.model.TipoNotificacao;

import java.time.LocalDateTime;
import java.util.UUID;

public record NotificacaoResponse(
    UUID id,
    TipoNotificacao tipo,
    String titulo,
    String mensagem,
    UUID projetoId,
    String projetoTitulo,
    boolean lida,
    LocalDateTime criadoEm,
    LocalDateTime lidaEm
) {
    public static NotificacaoResponse from(Notificacao n) {
        return new NotificacaoResponse(
            n.getId(),
            n.getTipo(),
            n.getTitulo(),
            n.getMensagem(),
            n.getProjetoId(),
            n.getProjetoTitulo(),
            n.isLida(),
            n.getCriadoEm(),
            n.getLidaEm()
        );
    }
}
