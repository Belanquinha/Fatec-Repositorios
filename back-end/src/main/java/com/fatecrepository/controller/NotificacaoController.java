package com.fatecrepository.controller;

import com.fatecrepository.dto.response.NotificacaoResponse;
import com.fatecrepository.dto.response.NotificacoesResumoResponse;
import com.fatecrepository.exception.UnauthorizedException;
import com.fatecrepository.security.CustomUserDetails;
import com.fatecrepository.service.NotificacaoService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/notificacoes")
@RequiredArgsConstructor
@Tag(name = "Notificações", description = "Notificações internas da plataforma para o usuário autenticado")
public class NotificacaoController {

    private final NotificacaoService notificacaoService;

    @GetMapping
    @Operation(summary = "Listar notificações do usuário autenticado")
    @SecurityRequirement(name = "Bearer JWT")
    public ResponseEntity<NotificacoesResumoResponse> listar(
        @AuthenticationPrincipal CustomUserDetails userDetails
    ) {
        if (userDetails == null) {
            throw new UnauthorizedException("Usuário não autenticado");
        }
        return ResponseEntity.ok(
            notificacaoService.listarDoUsuario(userDetails.getId(), userDetails.getUsername())
        );
    }

    @PatchMapping("/{id}/lida")
    @Operation(summary = "Marcar uma notificação como lida")
    @SecurityRequirement(name = "Bearer JWT")
    public ResponseEntity<NotificacaoResponse> marcarComoLida(
        @PathVariable UUID id,
        @AuthenticationPrincipal CustomUserDetails userDetails
    ) {
        if (userDetails == null) {
            throw new UnauthorizedException("Usuário não autenticado");
        }
        return ResponseEntity.ok(
            notificacaoService.marcarComoLida(id, userDetails.getId(), userDetails.getUsername())
        );
    }

    @PatchMapping("/ler-todas")
    @Operation(summary = "Marcar todas as notificações do usuário como lidas")
    @SecurityRequirement(name = "Bearer JWT")
    public ResponseEntity<Map<String, Integer>> marcarTodasComoLidas(
        @AuthenticationPrincipal CustomUserDetails userDetails
    ) {
        if (userDetails == null) {
            throw new UnauthorizedException("Usuário não autenticado");
        }
        int atualizadas = notificacaoService.marcarTodasComoLidas(
            userDetails.getId(), userDetails.getUsername()
        );
        return ResponseEntity.ok(Map.of("atualizadas", atualizadas));
    }
}
