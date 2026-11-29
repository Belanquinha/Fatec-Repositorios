package com.fatecrepository.dto.response;

import java.util.List;

public record NotificacoesResumoResponse(
    long naoLidas,
    List<NotificacaoResponse> itens
) {
}
