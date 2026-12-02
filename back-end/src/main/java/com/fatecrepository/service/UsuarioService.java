package com.fatecrepository.service;

import com.fatecrepository.dto.request.AtualizarPerfilRequest;
import com.fatecrepository.dto.response.InstituicaoResponse;
import com.fatecrepository.dto.response.PerfilPublicoUsuarioResponse;
import com.fatecrepository.dto.response.ProjetoResponse;
import com.fatecrepository.dto.response.UsuarioResponse;
import com.fatecrepository.exception.BadRequestException;
import com.fatecrepository.exception.ResourceNotFoundException;
import com.fatecrepository.mapper.ResponseMapper;
import com.fatecrepository.model.Projeto;
import com.fatecrepository.model.ProjetoEstado;
import com.fatecrepository.model.User;
import com.fatecrepository.model.UserRole;
import com.fatecrepository.repository.ProfessorInstituicaoRepository;
import com.fatecrepository.repository.ProjetoRepository;
import com.fatecrepository.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.Collections;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

@Slf4j
@Service
@Transactional(readOnly = true)
@RequiredArgsConstructor
public class UsuarioService {

    private final UserRepository userRepository;
    private final ProfessorInstituicaoRepository professorInstituicaoRepository;
    private final ProjetoRepository projetoRepository;
    private final ResponseMapper responseMapper;
    private final FileStorageService fileStorageService;

    public UsuarioResponse obterMeuPerfil(UUID usuarioId) {
        User usuario = userRepository.findById(usuarioId)
            .orElseThrow(() -> new ResourceNotFoundException("Usuário não encontrado"));
        return responseMapper.toUsuarioResponse(usuario);
    }

    @Transactional
    public UsuarioResponse atualizarMeuPerfil(UUID usuarioId, AtualizarPerfilRequest request) {
        User usuario = userRepository.findById(usuarioId)
            .orElseThrow(() -> new ResourceNotFoundException("Usuário não encontrado"));

        String nomeLimpo = request.getNome() == null ? "" : request.getNome().trim();
        if (nomeLimpo.length() < 2 || nomeLimpo.length() > 50) {
            throw new BadRequestException("O nome deve ter entre 2 e 50 caracteres");
        }

        String descricaoLimpa = request.getDescricao() == null
            ? null
            : request.getDescricao().replaceAll("[\\r\\n]+", " ").trim();
        if (descricaoLimpa != null && descricaoLimpa.isEmpty()) {
            descricaoLimpa = null;
        }
        if (descricaoLimpa != null && descricaoLimpa.length() > 250) {
            throw new BadRequestException("A descrição deve ter no máximo 250 caracteres");
        }

        String fotoNova = normalizarEValidarFotoUrl(request.getFotoUrl());
        String fotoAnterior = usuario.getFotoUrl();

        usuario.setNome(nomeLimpo);
        usuario.setDescricao(descricaoLimpa);
        usuario.setFotoUrl(fotoNova);
        usuario.setAtualizadoEm(LocalDateTime.now());

        User salvo = userRepository.save(usuario);

        if (fotoAnterior != null
            && fotoAnterior.startsWith("/uploads/")
            && !Objects.equals(fotoAnterior, fotoNova)) {
            String nomeArquivoAnterior = fotoAnterior.substring("/uploads/".length());
            int queryIdx = nomeArquivoAnterior.indexOf('?');
            if (queryIdx >= 0) {
                nomeArquivoAnterior = nomeArquivoAnterior.substring(0, queryIdx);
            }
            if (!nomeArquivoAnterior.isEmpty()) {
                fileStorageService.excluirArquivos(List.of(nomeArquivoAnterior));
            }
        }

        log.info("Perfil atualizado para o usuário: {}", usuarioId);
        return responseMapper.toUsuarioResponse(salvo);
    }

    private String normalizarEValidarFotoUrl(String raw) {
        if (raw == null) {
            return null;
        }
        String limpa = raw.trim();
        if (limpa.isEmpty()) {
            return null;
        }
        if (limpa.startsWith("/uploads/")
            || limpa.startsWith("https://")
            || limpa.startsWith("http://")
            || limpa.startsWith("data:image/")) {
            return limpa;
        }
        throw new BadRequestException("URL da foto de perfil inválida");
    }

    public PerfilPublicoUsuarioResponse obterPerfilPublico(UUID usuarioId) {
        log.info("Obtendo perfil público do usuário: {}", usuarioId);

        User usuario = userRepository.findById(usuarioId)
            .orElseThrow(() -> new ResourceNotFoundException("Usuário não encontrado"));

        List<InstituicaoResponse> instituicoes = Collections.emptyList();
        if (usuario.getRole() == UserRole.PROFESSOR) {
            instituicoes = professorInstituicaoRepository.buscarComInstituicao(usuarioId).stream()
                .map(pi -> responseMapper.toInstituicaoResponse(pi.getInstituicao()))
                .toList();
        }

        // LGPD & Regra de Negócio: vitrine pública só traz projetos estritamente APROVADOS.
        // Se aluno: projetos que ele é autor.
        // Se professor: projetos que ele é autor OU onde é o professor avaliador responsável.
        List<Projeto> projetosEntidades = projetoRepository.findProjetosAprovadosPorUsuario(
            usuarioId, usuario.getEmail(), ProjetoEstado.APROVADO
        );

        List<ProjetoResponse> projetos = projetosEntidades.stream()
            .map(p -> {
                ProjetoResponse resp = responseMapper.toProjetoResponse(p);
                enriquecerESanitizarProjeto(resp);
                return resp;
            })
            .toList();

        return PerfilPublicoUsuarioResponse.builder()
            .id(usuario.getId())
            .nome(usuario.getNome())
            .role(usuario.getRole())
            .fotoUrl(usuario.getFotoUrl())
            .descricao(usuario.getDescricao())
            .instituicoes(instituicoes)
            .projetos(projetos)
            .build();
    }

    private void enriquecerESanitizarProjeto(ProjetoResponse resp) {
        if (resp == null) return;
        if (resp.getEmailProfessorResponsavel() != null) {
            userRepository.findByEmail(resp.getEmailProfessorResponsavel())
                .ifPresent(u -> {
                    resp.setNomeProfessorResponsavel(u.getNome());
                    if (u.getRole() == UserRole.PROFESSOR) {
                        resp.setProfessorResponsavelId(u.getId());
                    }
                });
        }
        // LGPD: remove e-mail e motivos internos na vitrine pública
        resp.setEmailProfessorResponsavel(null);
        resp.setMotivoRejeicao(null);
        resp.setMotivoDevolucao(null);
    }
}
