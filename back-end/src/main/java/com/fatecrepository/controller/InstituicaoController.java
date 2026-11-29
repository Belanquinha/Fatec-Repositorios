package com.fatecrepository.controller;

import com.fatecrepository.dto.request.InstituicaoRequest;
import com.fatecrepository.dto.response.CursoResponse;
import com.fatecrepository.dto.response.InstituicaoResponse;
import com.fatecrepository.dto.response.PerfilInstituicaoResponse;
import com.fatecrepository.service.InstituicaoService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

@Slf4j
@RestController
@RequestMapping("/instituicoes")
@Tag(name = "Instituições", description = "Endpoints para gerenciamento de instituições")
public class InstituicaoController {

    @Autowired
    private InstituicaoService instituicaoService;

    @GetMapping
    @Operation(summary = "Listar todas as instituições", description = "Retorna uma lista de todas as instituições cadastradas")
    @ApiResponses(value = {
        @ApiResponse(responseCode = "200", description = "Lista de instituições retornada com sucesso"),
        @ApiResponse(responseCode = "500", description = "Erro interno do servidor")
    })
    public ResponseEntity<List<InstituicaoResponse>> obterTodas() {
        log.info("GET /instituicoes");
        List<InstituicaoResponse> instituicoes = instituicaoService.obterTodas();
        return ResponseEntity.ok()
            .cacheControl(CacheControl.maxAge(5, TimeUnit.MINUTES).cachePublic())
            .body(instituicoes);
    }

    @GetMapping("/{id}")
    @Operation(summary = "Obter instituição por ID", description = "Retorna uma instituição específica pelo seu ID")
    @ApiResponses(value = {
        @ApiResponse(responseCode = "200", description = "Instituição encontrada"),
        @ApiResponse(responseCode = "404", description = "Instituição não encontrada"),
        @ApiResponse(responseCode = "500", description = "Erro interno do servidor")
    })
    public ResponseEntity<InstituicaoResponse> obterPorId(
        @Parameter(description = "ID da instituição") @PathVariable UUID id) {
        log.info("GET /instituicoes/{}", id);
        InstituicaoResponse instituicao = instituicaoService.obterPorId(id);
        return ResponseEntity.ok(instituicao);
    }

    @GetMapping("/{id}/cursos")
    @Operation(summary = "Listar cursos oferecidos pela instituição",
        description = "Retorna a lista de cursos ativos oferecidos pela instituição, ordenados alfabeticamente")
    @ApiResponses(value = {
        @ApiResponse(responseCode = "200", description = "Lista de cursos retornada com sucesso"),
        @ApiResponse(responseCode = "404", description = "Instituição não encontrada")
    })
    public ResponseEntity<List<CursoResponse>> obterCursosDaInstituicao(
        @Parameter(description = "ID da instituição") @PathVariable UUID id) {
        log.info("GET /instituicoes/{}/cursos", id);
        return ResponseEntity.ok(instituicaoService.obterCursosDaInstituicao(id));
    }

    @GetMapping("/{id}/perfil")
    @Operation(summary = "Obter perfil público da instituição",
        description = "Retorna os dados da instituição, cursos oferecidos e projetos aprovados paginados (com limite por página e filtro opcional por curso)")
    @ApiResponses(value = {
        @ApiResponse(responseCode = "200", description = "Perfil retornado com sucesso"),
        @ApiResponse(responseCode = "404", description = "Instituição não encontrada"),
        @ApiResponse(responseCode = "500", description = "Erro interno do servidor")
    })
    public ResponseEntity<PerfilInstituicaoResponse> obterPerfil(
        @Parameter(description = "ID da instituição") @PathVariable UUID id,
        @Parameter(description = "Número da página (0-indexada)") @RequestParam(defaultValue = "0") int page,
        @Parameter(description = "Quantidade de projetos por página (mín. 1, máx. 50)") @RequestParam(defaultValue = "12") int size,
        @Parameter(description = "ID do curso para filtrar os projetos") @RequestParam(required = false) UUID cursoId) {
        log.info("GET /instituicoes/{}/perfil?page={}&size={}&cursoId={}", id, page, size, cursoId);
        return ResponseEntity.ok(instituicaoService.obterPerfil(id, page, size, cursoId));
    }

    @PostMapping
    @Operation(summary = "Criar nova instituição", description = "Cria uma nova instituição no sistema")
    @SecurityRequirement(name = "Bearer JWT")
    @ApiResponses(value = {
        @ApiResponse(responseCode = "201", description = "Instituição criada com sucesso"),
        @ApiResponse(responseCode = "400", description = "Requisição inválida"),
        @ApiResponse(responseCode = "401", description = "Não autorizado"),
        @ApiResponse(responseCode = "500", description = "Erro interno do servidor")
    })
    public ResponseEntity<InstituicaoResponse> criar(@Valid @RequestBody InstituicaoRequest request) {
        log.info("POST /instituicoes: {}", request.getNome());
        InstituicaoResponse instituicao = instituicaoService.criar(request);
        return ResponseEntity.status(HttpStatus.CREATED).body(instituicao);
    }

    @PutMapping("/{id}")
    @Operation(summary = "Atualizar instituição", description = "Atualiza uma instituição existente")
    @SecurityRequirement(name = "Bearer JWT")
    @ApiResponses(value = {
        @ApiResponse(responseCode = "200", description = "Instituição atualizada com sucesso"),
        @ApiResponse(responseCode = "400", description = "Requisição inválida"),
        @ApiResponse(responseCode = "401", description = "Não autorizado"),
        @ApiResponse(responseCode = "404", description = "Instituição não encontrada"),
        @ApiResponse(responseCode = "500", description = "Erro interno do servidor")
    })
    public ResponseEntity<InstituicaoResponse> atualizar(
        @Parameter(description = "ID da instituição") @PathVariable UUID id,
        @Valid @RequestBody InstituicaoRequest request) {
        log.info("PUT /instituicoes/{}", id);
        InstituicaoResponse instituicao = instituicaoService.atualizar(id, request);
        return ResponseEntity.ok(instituicao);
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "Deletar instituição", description = "Remove uma instituição do sistema")
    @SecurityRequirement(name = "Bearer JWT")
    @ApiResponses(value = {
        @ApiResponse(responseCode = "204", description = "Instituição deletada com sucesso"),
        @ApiResponse(responseCode = "401", description = "Não autorizado"),
        @ApiResponse(responseCode = "404", description = "Instituição não encontrada"),
        @ApiResponse(responseCode = "500", description = "Erro interno do servidor")
    })
    public ResponseEntity<Void> deletar(@Parameter(description = "ID da instituição") @PathVariable UUID id) {
        log.info("DELETE /instituicoes/{}", id);
        instituicaoService.deletar(id);
        return ResponseEntity.noContent().build();
    }
}

