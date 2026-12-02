package com.fatecrepository.service;

import com.fatecrepository.dto.request.IntegranteRequest;
import com.fatecrepository.dto.request.ProjetoCreateRequest;
import com.fatecrepository.dto.response.ProjetoResponse;
import com.fatecrepository.exception.BadRequestException;
import com.fatecrepository.exception.ConflictException;
import com.fatecrepository.exception.ResourceNotFoundException;
import com.fatecrepository.mapper.ResponseMapper;
import com.fatecrepository.model.*;
import com.fatecrepository.repository.CursoRepository;
import com.fatecrepository.repository.InstituicaoCursoRepository;
import com.fatecrepository.repository.InstituicaoRepository;
import com.fatecrepository.repository.ProfessorInstituicaoRepository;
import com.fatecrepository.repository.ProjetoRepository;
import com.fatecrepository.repository.UserRepository;
import com.fatecrepository.security.CustomUserDetails;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

@Slf4j
@Service
@RequiredArgsConstructor
public class ProjetoService {

    private final ProjetoRepository projetoRepository;
    private final InstituicaoRepository instituicaoRepository;
    private final CursoRepository cursoRepository;
    private final InstituicaoCursoRepository instituicaoCursoRepository;
    private final UserRepository userRepository;
    private final ProfessorInstituicaoRepository vinculoRepository;
    private final ResponseMapper responseMapper;
    private final NotificacaoProjetoService notificacaoProjetoService;
    private final NotificacaoService notificacaoService;
    private final JogoStorageService jogoStorageService;

    @Transactional
    public ProjetoResponse criar(ProjetoCreateRequest request, UUID autorId) {
        log.info("Criando novo projeto: {} pelo autorId: {}", request.getTitulo(), autorId);

        User autor = userRepository.findById(autorId)
            .orElseThrow(() -> new ResourceNotFoundException("Usuário autor não encontrado"));

        CatalogoValidado catalogo = validarCatalogo(request);
        validarIntegrantes(request.getIntegrantes());
        List<String> palavrasChave = normalizarEValidarPalavrasChave(request.getPalavrasChave());
        String emailResponsavel = validarEmailResponsavel(request.getEmailProfessorResponsavel());

        Projeto projeto = new Projeto();
        projeto.setTitulo(request.getTitulo().trim());
        projeto.setDescricaoCurta(request.getDescricaoCurta().trim());
        projeto.setConteudoEditorJs(request.getConteudoEditorJs());
        projeto.setLinkRepositorio(request.getLinkRepositorio() != null ? request.getLinkRepositorio().trim() : null);
        aplicarModeloProjeto(projeto, request, null);
        projeto.setImagemCapaUrl(request.getImagemCapaUrl());
        projeto.setPalavrasChave(palavrasChave);
        projeto.setAnoPublicado(request.getAnoPublicado() != null ? request.getAnoPublicado() : LocalDate.now().getYear());
        projeto.setEstado(ProjetoEstado.AGUARDANDO_APROVACAO); // Regra AD-7: nasce diretamente aguardando aprovação
        projeto.setMotivoRejeicao(null);
        projeto.setEmailProfessorResponsavel(emailResponsavel); // Regra AD-6
        projeto.setInstituicao(catalogo.instituicao());
        projeto.setCurso(catalogo.curso());
        projeto.setAutor(autor);
        projeto.setCriadoEm(LocalDateTime.now());
        projeto.setAtualizadoEm(LocalDateTime.now());

        for (IntegranteRequest iReq : request.getIntegrantes()) {
            projeto.adicionarIntegrante(novoIntegrante(iReq));
        }

        Projeto salvo = projetoRepository.save(projeto);
        log.info("Projeto criado com sucesso! ID: {}, Estado: {}", salvo.getId(), salvo.getEstado());

        if (notificacaoService != null) {
            notificacaoService.registrarProjetoSubmetido(salvo);
        }
        registrarNotificacaoPosCommit(salvo);

        ProjetoResponse resp = responseMapper.toProjetoResponse(salvo);
        preencherNomeProfessor(resp);

        return resp;
    }

    /**
     * Edição e reenvio pelo autor (SPEC-exclusao-projetos §4.3 / CAP-D2).
     *
     * <p>Só vale para {@code ALTERACOES_SOLICITADAS}: o professor devolveu e o autor
     * ajusta. Aplica os mesmos campos e a mesma validação da criação, troca o
     * responsável pelo e-mail do body e devolve o projeto à fila como
     * {@code REENVIADO}. Não dispara notificação de submissão (e-mail fora da spec).
     */
    @Transactional
    public ProjetoResponse editar(UUID projetoId, UUID autorId, ProjetoCreateRequest request) {
        Projeto projeto = buscarProjetoDoAutor(projetoId, autorId);
        if (projeto.getEstado() != ProjetoEstado.ALTERACOES_SOLICITADAS) {
            throw new ConflictException(
                "O projeto só pode ser editado quando está em ALTERACOES_SOLICITADAS (estado atual: "
                    + projeto.getEstado().name() + ")");
        }

        CatalogoValidado catalogo = validarCatalogo(request);
        validarIntegrantes(request.getIntegrantes());
        List<String> palavrasChave = normalizarEValidarPalavrasChave(request.getPalavrasChave());
        String emailResponsavel = validarEmailResponsavel(request.getEmailProfessorResponsavel());
        String pacoteAnterior = projeto.getArquivoJogoId();

        LocalDateTime agora = LocalDateTime.now();
        projeto.setTitulo(request.getTitulo().trim());
        projeto.setDescricaoCurta(request.getDescricaoCurta().trim());
        projeto.setConteudoEditorJs(request.getConteudoEditorJs());
        projeto.setLinkRepositorio(request.getLinkRepositorio() != null ? request.getLinkRepositorio().trim() : null);
        aplicarModeloProjeto(projeto, request, pacoteAnterior);
        projeto.setImagemCapaUrl(request.getImagemCapaUrl());
        projeto.setPalavrasChave(palavrasChave);
        projeto.setAnoPublicado(request.getAnoPublicado() != null ? request.getAnoPublicado() : LocalDate.now().getYear());
        projeto.setInstituicao(catalogo.instituicao());
        projeto.setCurso(catalogo.curso());
        // O e-mail do responsável passa a ser o informado no body (§4.3): a conta
        // anterior pode ter sido removida ou o autor pode ter corrigido a indicação.
        projeto.setEmailProfessorResponsavel(emailResponsavel);
        projeto.setEstado(ProjetoEstado.REENVIADO);
        projeto.setReenviadoEm(agora);
        projeto.setAtualizadoEm(agora);

        substituirIntegrantes(projeto, request.getIntegrantes());

        Projeto salvo = projetoRepository.saveAndFlush(projeto);
        if (pacoteAnterior != null && !pacoteAnterior.equals(salvo.getArquivoJogoId())) {
            jogoStorageService.excluirPacotes(List.of(pacoteAnterior));
        }
        if (notificacaoService != null) {
            notificacaoService.registrarProjetoReenviado(salvo);
        }
        log.info("Projeto {} reenviado pelo autor {}", projetoId, autorId);

        ProjetoResponse resp = responseMapper.toProjetoResponse(salvo);
        preencherNomeProfessor(resp);
        return resp;
    }

    /**
     * Devolução pelo professor responsável (SPEC-exclusao-projetos §4.3 / CAP-D1 +
     * requisição de mudança pós-aprovação).
     *
     * <p>Aceita projetos em {@code AGUARDANDO_APROVACAO}, {@code REENVIADO} ou já
     * {@code APROVADO}: o projeto passa para {@code ALTERACOES_SOLICITADAS} com a
     * justificativa registrada, saindo da vitrine pública (se já estava aprovado) e
     * disparando notificação na plataforma e por e-mail ao aluno autor.
     */
    @Transactional
    public ProjetoResponse devolver(UUID projetoId, UUID professorId, String motivo) {
        if (motivo == null || motivo.trim().isEmpty()) {
            throw new BadRequestException("O motivo da devolução é obrigatório");
        }
        Projeto projeto = buscarProjeto(projetoId);
        User professor = buscarProfessor(professorId);
        verificarPermissaoAvaliacao(projeto, professor);
        ProjetoEstado estadoAnterior = projeto.getEstado();
        if (!estadoDevolvivel(estadoAnterior)) {
            throw new ConflictException(
                "O projeto não pode ser devolvido no estado atual: " + estadoAnterior.name());
        }
        boolean estavaAprovado = estadoAnterior == ProjetoEstado.APROVADO;

        LocalDateTime agora = LocalDateTime.now();
        projeto.setEstado(ProjetoEstado.ALTERACOES_SOLICITADAS);
        projeto.setMotivoDevolucao(motivo.trim());
        projeto.setDevolvidoEm(agora);
        projeto.setDevolvidoPorId(professorId);
        projeto.setAtualizadoEm(agora);

        Projeto salvo = projetoRepository.save(projeto);
        log.info("Projeto {} devolvido pelo professor {} (de {} para ALTERACOES_SOLICITADAS)",
            projetoId, professorId, estadoAnterior);

        if (notificacaoService != null) {
            notificacaoService.registrarProjetoDevolvido(salvo, salvo.getMotivoDevolucao(), estavaAprovado);
        }
        registrarNotificacaoAvaliacaoPosCommit(
            salvo,
            professor,
            ProjetoEstado.ALTERACOES_SOLICITADAS,
            salvo.getMotivoDevolucao(),
            estavaAprovado
        );

        ProjetoResponse resp = responseMapper.toProjetoResponse(salvo);
        preencherNomeProfessor(resp);
        return resp;
    }

    /**
     * Detalhe de um projeto.
     *
     * <p>O endpoint é {@code permitAll} (a vitrine pública linka o detalhe de
     * aprovados sem sessão), então a visibilidade é decidida aqui, pelo estado
     * do projeto e por quem chama:
     *
     * <ul>
     *   <li>{@code APROVADO} → público, como antes;
     *   <li>qualquer outro estado → só o autor (acompanhamento) ou o professor
     *       responsável indicado na submissão (revisão/avaliação). ADMIN não é
     *       autor nem avaliador e não enxerga o projeto.
     * </ul>
     *
     * <p>Quem não pode ver recebe 404 e não 403 de propósito: um 403 confirmaria
     * que o UUID existe, e a simples existência de um projeto pendente de
     * aprovação não é informação pública.
     */
    @Transactional(readOnly = true)
    public ProjetoResponse obterPorId(UUID id, CustomUserDetails usuario) {
        log.info("Buscando projeto por ID: {}", id);
        Projeto projeto = projetoRepository.findById(id)
            .orElseThrow(() -> new ResourceNotFoundException("Projeto não encontrado"));

        // REMOVIDO some do detalhe inclusive para o autor: a reversão acontece
        // em /projetos/removidos, não na vitrine.
        if (projeto.getEstado() == ProjetoEstado.REMOVIDO) {
            log.info("GET /projetos/{} negado: projeto removido", id);
            throw new ResourceNotFoundException("Projeto não encontrado");
        }

        if (projeto.getEstado() != ProjetoEstado.APROVADO && !podeVerNaoAprovado(projeto, usuario)) {
            log.info("GET /projetos/{} negado para {}: projeto {} não está aprovado",
                id, usuario == null ? "anônimo" : usuario.getUsername(), projeto.getEstado());
            throw new ResourceNotFoundException("Projeto não encontrado");
        }

        ProjetoResponse resp = responseMapper.toProjetoResponse(projeto);
        preencherNomeProfessor(resp);
        if (projeto.getEstado() == ProjetoEstado.APROVADO) {
            boolean ehResponsavel = usuario != null
                && projeto.getEmailProfessorResponsavel() != null
                && projeto.getEmailProfessorResponsavel().equalsIgnoreCase(usuario.getUsername());
            if (!ehResponsavel) {
                resp.setEmailProfessorResponsavel(null);
            }
            resp.setMotivoRejeicao(null);
            resp.setMotivoDevolucao(null);
        }
        // Visão interna (autor/professor responsável): mantém o e-mail operacional
        // e o motivo da rejeição, que é o retorno que o autor precisa ler.
        return resp;
    }

    /**
     * Autor ou professor responsável. A regra é a mesma da avaliação
     * ({@code emailProfessorResponsavel}): quem indica o responsável é quem
     * revisa, e quem submeteu é quem acompanha. ADMIN fica de fora — é papel de
     * gestão do catálogo, sem fluxo de submissão nem de revisão.
     */
    private boolean podeVerNaoAprovado(Projeto projeto, CustomUserDetails usuario) {
        if (usuario == null) {
            return false;
        }
        if (projeto.getAutor() != null && projeto.getAutor().getId().equals(usuario.getId())) {
            return true;
        }
        return projeto.getEmailProfessorResponsavel() != null
            && projeto.getEmailProfessorResponsavel().equalsIgnoreCase(usuario.getUsername());
    }

    @Transactional(readOnly = true)
    public List<ProjetoResponse> obterMeusProjetos(UUID autorId) {
        log.info("Buscando projetos do usuário: {}", autorId);
        // REMOVIDO fica de fora: a remoção é listada em /projetos/removidos e o
        // card de um projeto removido não deve reaparecer na aba de publicados.
        // Para PROFESSOR, inclui também projetos APROVADO em que ele é o orientador
        // responsável, permitindo consultá-los e solicitar mudanças na aba "Aprovados".
        User usuario = userRepository.findById(autorId).orElse(null);
        List<Projeto> projetos;
        if (usuario != null && usuario.getRole() == UserRole.PROFESSOR
            && usuario.getEmail() != null && !usuario.getEmail().isBlank()) {
            projetos = projetoRepository.findMeusOuOrientadosAprovados(
                autorId,
                usuario.getEmail(),
                ProjetoEstado.REMOVIDO,
                ProjetoEstado.APROVADO
            );
        } else {
            projetos = projetoRepository
                .findByAutorIdAndEstadoNotOrderByCriadoEmDesc(autorId, ProjetoEstado.REMOVIDO);
        }
        return projetos.stream()
            .map(p -> {
                ProjetoResponse resp = responseMapper.toProjetoResponse(p);
                preencherNomeProfessor(resp);
                if (p.getEstado() == ProjetoEstado.APROVADO) {
                    resp.setMotivoRejeicao(null);
                    resp.setMotivoDevolucao(null);
                }
                return resp;
            })
            .toList();
    }

    @Transactional(readOnly = true)
    public List<ProjetoResponse> listarPublicos() {
        log.info("Buscando projetos públicos com estado APROVADO");
        List<Projeto> projetos = projetoRepository.findByEstadoOrderByCriadoEmDesc(ProjetoEstado.APROVADO);
        return projetos.stream()
            .map(p -> {
                ProjetoResponse resp = responseMapper.toProjetoResponse(p);
                preencherNomeProfessor(resp);
                // Vitrine pública: nome da conta, nunca e-mail (LGPD).
                resp.setEmailProfessorResponsavel(null);
                resp.setMotivoRejeicao(null);
                resp.setMotivoDevolucao(null);
                return resp;
            })
            .toList();
    }

    @Transactional(readOnly = true)
    public List<ProjetoResponse> listarPendentesParaProfessor(UUID professorId) {
        User professor = userRepository.findById(professorId)
            .orElseThrow(() -> new ResourceNotFoundException("Professor não encontrado"));
        if (professor.getRole() != UserRole.PROFESSOR) {
            throw new AccessDeniedException("Somente professores podem avaliar projetos");
        }
        // Regra vigente: fila por e-mail do responsável (sem barreira de vínculo).
        // O vínculo continua como organização da fila no front (aviso "revise a
        // instituição"), não como autorização — o vínculo é auto-declarado e a
        // identidade já é garantida pelo MSAL. Filtro ativo mantido (inativa some da fila).
        // Fila = AGUARDANDO_APROVACAO + REENVIADO (SPEC-exclusao-projetos §4.2):
        // projeto devolvido e reenviado volta para o professor responsável.
        List<Projeto> candidatos = projetoRepository
            .findByEstadoInAndEmailProfessorResponsavelIgnoreCaseOrderByCriadoEmDesc(
                List.of(ProjetoEstado.AGUARDANDO_APROVACAO, ProjetoEstado.REENVIADO),
                professor.getEmail());
        return candidatos.stream()
            .filter(p -> p.getInstituicao() != null && p.getInstituicao().isAtivo())
            .map(p -> {
                ProjetoResponse resp = responseMapper.toProjetoResponse(p);
                preencherNomeProfessor(resp);
                return resp;
            })
            .toList();
    }

    @Transactional
    public ProjetoResponse aprovar(UUID projetoId, UUID professorId) {
        Projeto projeto = buscarProjeto(projetoId);
        User professor = buscarProfessor(professorId);
        verificarPermissaoAvaliacao(projeto, professor);
        if (!estadoAvaliavel(projeto)) {
            throw new ConflictException("Projeto já avaliado (estado atual: " + projeto.getEstado().name() + ")");
        }
        projeto.setEstado(ProjetoEstado.APROVADO);
        projeto.setMotivoRejeicao(null);
        projeto.setMotivoDevolucao(null);
        projeto.setAtualizadoEm(LocalDateTime.now());
        Projeto salvo = projetoRepository.save(projeto);
        log.info("Projeto {} APROVADO pelo professor {}", projetoId, professorId);
        if (notificacaoService != null) {
            notificacaoService.registrarProjetoAprovado(salvo);
        }
        registrarNotificacaoAvaliacaoPosCommit(salvo, professor, ProjetoEstado.APROVADO, null);
        ProjetoResponse respAprovado = responseMapper.toProjetoResponse(salvo);
        preencherNomeProfessor(respAprovado);
        return respAprovado;
    }

    @Transactional
    public ProjetoResponse rejeitar(UUID projetoId, UUID professorId, String motivo) {
        if (motivo == null || motivo.trim().isEmpty()) {
            throw new BadRequestException("O motivo da rejeição é obrigatório");
        }
        Projeto projeto = buscarProjeto(projetoId);
        User professor = buscarProfessor(professorId);
        verificarPermissaoAvaliacao(projeto, professor);
        if (!estadoAvaliavel(projeto)) {
            throw new ConflictException("Projeto já avaliado (estado atual: " + projeto.getEstado().name() + ")");
        }
        projeto.setEstado(ProjetoEstado.REJEITADO);
        projeto.setMotivoRejeicao(motivo.trim());
        projeto.setAtualizadoEm(LocalDateTime.now());
        Projeto salvo = projetoRepository.save(projeto);
        log.info("Projeto {} REJEITADO pelo professor {}", projetoId, professorId);
        if (notificacaoService != null) {
            notificacaoService.registrarProjetoRejeitado(salvo, salvo.getMotivoRejeicao());
        }
        registrarNotificacaoAvaliacaoPosCommit(salvo, professor, ProjetoEstado.REJEITADO, salvo.getMotivoRejeicao());
        ProjetoResponse respRejeitado = responseMapper.toProjetoResponse(salvo);
        preencherNomeProfessor(respRejeitado);
        return respRejeitado;
    }

    /**
     * Preenche {@code nomeProfessorResponsavel} a partir da conta cadastrada.
     * "Professor Convidado" (e-mail livre, Story 3.2) fica com nome null — o front
     * exibe o rótulo de convidado nesse caso. Nunca falha: lookup é best-effort.
     */
    private void preencherNomeProfessor(ProjetoResponse resp) {
        if (resp == null || resp.getEmailProfessorResponsavel() == null) {
            return;
        }
        try {
            userRepository.findByEmail(resp.getEmailProfessorResponsavel())
                .ifPresent(u -> {
                    resp.setNomeProfessorResponsavel(u.getNome());
                    if (u.getRole() == UserRole.PROFESSOR) {
                        resp.setProfessorResponsavelId(u.getId());
                    }
                });
        } catch (Exception e) {
            log.warn("Não foi possível resolver o nome do professor responsável", e);
        }
    }

    private Projeto buscarProjeto(UUID projetoId) {
        return projetoRepository.findById(projetoId)
            .orElseThrow(() -> new ResourceNotFoundException("Projeto não encontrado"));
    }

    private User buscarProfessor(UUID professorId) {
        User professor = userRepository.findById(professorId)
            .orElseThrow(() -> new ResourceNotFoundException("Professor não encontrado"));
        if (professor.getRole() != UserRole.PROFESSOR) {
            throw new AccessDeniedException("Somente professores podem avaliar projetos");
        }
        return professor;
    }

    /**
     * Regra de avaliação: somente o professor indicado como responsável na submissão
     * ({@code emailProfessorResponsavel}) pode aprovar/rejeitar — sem exigir vínculo
     * com a instituição (o vínculo é auto-declarado; a identidade vem do MSAL).
     * O front exibe aviso para revisar a instituição quando não vinculado.
     */
    private void verificarPermissaoAvaliacao(Projeto projeto, User professor) {
            if (projeto.getEmailProfessorResponsavel() == null
                || !projeto.getEmailProfessorResponsavel().equalsIgnoreCase(professor.getEmail())) {
                throw new AccessDeniedException("Somente o professor responsável indicado na submissão pode avaliar este projeto");
            }
        }

    /** Fila e avaliação: AGUARDANDO_APROVACAO ou REENVIADO (§4.2). */
    private boolean estadoAvaliavel(Projeto projeto) {
        return projeto.getEstado() == ProjetoEstado.AGUARDANDO_APROVACAO
            || projeto.getEstado() == ProjetoEstado.REENVIADO;
    }

    /** Devolução para ajustes: pendentes na fila ou projeto já aprovado pelo orientador. */
    private boolean estadoDevolvivel(ProjetoEstado estado) {
        return estado == ProjetoEstado.AGUARDANDO_APROVACAO
            || estado == ProjetoEstado.REENVIADO
            || estado == ProjetoEstado.APROVADO;
    }

    // ------------------------------------------------------------------
    // Validações compartilhadas entre criação e edição (§4.3)
    // ------------------------------------------------------------------

    private record CatalogoValidado(Instituicao instituicao, Curso curso) {}

    private void aplicarModeloProjeto(Projeto projeto, ProjetoCreateRequest request, String pacoteAnterior) {
        TipoProjeto tipo = TipoProjeto.GITHUB;
        if (request.getTipoProjeto() != null && !request.getTipoProjeto().isBlank()) {
            try {
                tipo = TipoProjeto.valueOf(request.getTipoProjeto().trim().toUpperCase());
            } catch (IllegalArgumentException e) {
                throw new BadRequestException("Modelo de projeto inválido. Use GITHUB ou JOGO.");
            }
        }
        projeto.setTipoProjeto(tipo);

        if (tipo == TipoProjeto.JOGO) {
            String arquivoId = request.getArquivoJogoId() != null ? request.getArquivoJogoId().trim() : null;
            String executavel = request.getExecutavelPrincipal() != null
                ? request.getExecutavelPrincipal().trim().replace('\\', '/') : null;

            // Se está editando e manteve o mesmo arquivoJogoId, valida que ainda existe.
            var pacote = jogoStorageService.validarPacoteEExecutavel(arquivoId, executavel);
            projeto.setArquivoJogoId(pacote.arquivoJogoId());
            if (projeto.getArquivoJogoNomeOriginal() == null || !pacote.arquivoJogoId().equals(pacoteAnterior)) {
                projeto.setArquivoJogoNomeOriginal(pacote.nomeOriginal());
            }
            projeto.setArquivoJogoTamanhoBytes(pacote.tamanhoBytes());
            projeto.setArquivoJogoSha256(pacote.sha256());
            projeto.setExecutavelPrincipal(executavel);
        } else {
            projeto.setArquivoJogoId(null);
            projeto.setArquivoJogoNomeOriginal(null);
            projeto.setArquivoJogoTamanhoBytes(null);
            projeto.setArquivoJogoSha256(null);
            projeto.setExecutavelPrincipal(null);
        }
    }

    private CatalogoValidado validarCatalogo(ProjetoCreateRequest request) {
        Instituicao instituicao = instituicaoRepository.findById(request.getInstituicaoId())
            .orElseThrow(() -> new ResourceNotFoundException("Instituição informada não encontrada"));

        if (!instituicao.isAtivo()) {
            throw new BadRequestException("A instituição selecionada está inativa no catálogo");
        }

        if (request.getCursoId() == null) {
            throw new BadRequestException("O curso do projeto é obrigatório");
        }

        Curso curso = cursoRepository.findById(request.getCursoId())
            .orElseThrow(() -> new ResourceNotFoundException("Curso informado não encontrado"));

        if (!curso.isAtivo()) {
            throw new BadRequestException("O curso selecionado está inativo no catálogo");
        }

        if (!instituicaoCursoRepository.existsByInstituicaoIdAndCursoId(instituicao.getId(), curso.getId())) {
            throw new BadRequestException("O curso selecionado não é oferecido pela instituição informada");
        }

        return new CatalogoValidado(instituicao, curso);
    }

    private static final int MAX_PALAVRAS_CHAVE = 4;
    private static final Pattern EMAIL_PATTERN = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");
    private static final Pattern URL_CONTATO_PATTERN = Pattern.compile("^(https?://|www\\.|linkedin\\.com/).+", Pattern.CASE_INSENSITIVE);

    private List<String> normalizarEValidarPalavrasChave(List<String> palavrasChave) {
        if (palavrasChave == null || palavrasChave.isEmpty()) {
            return new ArrayList<>();
        }
        List<String> resultado = new ArrayList<>();
        Set<String> vistas = new HashSet<>();
        for (String item : palavrasChave) {
            if (item == null) {
                continue;
            }
            String limpa = item.trim();
            if (limpa.isEmpty()) {
                continue;
            }
            String chave = limpa.toLowerCase(Locale.ROOT);
            if (vistas.add(chave)) {
                resultado.add(limpa);
            }
        }
        if (resultado.size() > MAX_PALAVRAS_CHAVE) {
            throw new BadRequestException("O projeto pode ter no máximo " + MAX_PALAVRAS_CHAVE + " palavras-chave");
        }
        return resultado;
    }

    private void validarIntegrantes(List<IntegranteRequest> integrantes) {
        if (integrantes == null || integrantes.isEmpty()) {
            throw new BadRequestException("O projeto deve conter pelo menos 1 integrante");
        }
        for (IntegranteRequest integrante : integrantes) {
            if (integrante == null || integrante.getLinkLinkedin() == null || integrante.getLinkLinkedin().isBlank()) {
                continue;
            }
            String contato = integrante.getLinkLinkedin().trim();
            boolean ehEmail = EMAIL_PATTERN.matcher(contato).matches();
            boolean ehUrl = URL_CONTATO_PATTERN.matcher(contato).matches();
            if (!ehEmail && !ehUrl) {
                throw new BadRequestException(
                    "O contato do integrante deve ser um link do LinkedIn ou um e-mail válido");
            }
        }
    }

    /**
     * Story 3.2 + MSAL CPS-only: o responsável precisa ser alcançável pelo login
     * Microsoft (só @cps.sp.gov.br vira PROFESSOR; @aluno.* e externo caem em ALUNO
     * e nunca conseguiriam aprovar — seria órfão permanente). Falha rápido aqui.
     *
     * @return e-mail normalizado (minúsculas) para gravar no projeto
     */
    private String validarEmailResponsavel(String emailBruto) {
        String email = emailBruto.trim().toLowerCase();
        if (email.endsWith("@aluno.cps.sp.gov.br") || !email.endsWith("@cps.sp.gov.br")) {
            throw new BadRequestException("O e-mail do professor responsável deve ser institucional (@cps.sp.gov.br)");
        }
        userRepository.findByEmail(email).ifPresent(u -> {
            if (u.getRole() != UserRole.PROFESSOR) {
                throw new BadRequestException("O e-mail informado pertence a um usuário que não é professor");
            }
        });
        return email;
    }

    private Integrante novoIntegrante(IntegranteRequest iReq) {
        Integrante integrante = new Integrante();
        integrante.setNome(iReq.getNome().trim());
        integrante.setLinkLinkedin(iReq.getLinkLinkedin() != null ? iReq.getLinkLinkedin().trim() : null);
        integrante.setCriadoEm(LocalDateTime.now());
        return integrante;
    }

    /**
     * Substitui os integrantes na edição. Sem bulk delete: manter a entidade
     * gerenciada durante toda a transação é o que permite ao orphanRemoval
     * apagar os antigos no flush — desanexar no meio (clearAutomatically) faz o
     * merge tentar cascatear integrantes já deletados (ObjectNotFoundException).
     */
    private void substituirIntegrantes(Projeto projeto, List<IntegranteRequest> requisicoes) {
        projeto.getIntegrantes().clear();
        for (IntegranteRequest iReq : requisicoes) {
            projeto.adicionarIntegrante(novoIntegrante(iReq));
        }
    }

    private Projeto buscarProjetoDoAutor(UUID projetoId, UUID autorId) {
        Projeto projeto = buscarProjeto(projetoId);
        if (projeto.getAutor() == null || !projeto.getAutor().getId().equals(autorId)) {
            throw new AccessDeniedException("Somente o autor do projeto pode realizar esta operação");
        }
        return projeto;
    }

        /**
         * Agenda a notificação de submissão para depois do commit.
         *
         * <p>Pós-commit é o que garante a regra de ouro: se o provedor de e-mail cair,
         * o projeto permanece {@code AGUARDANDO_APROVACAO}. Um rollback por falha de
         * envio nunca pode desfazer uma submissão válida. Os valores são copiados da
         * entidade aqui, ainda dentro da transação, porque a entrega é assíncrona e
         * não haverá mais sessão JPA aberta quando ela rodar.
         */
        private void registrarNotificacaoPosCommit(Projeto projeto) {
            if (!TransactionSynchronizationManager.isSynchronizationActive()) {
                log.warn("Sem sincronização de transação ativa: notificação do projeto {} não será disparada",
                    projeto.getId());
                return;
            }
            ProjetoSubmetidoNotificacao dados = new ProjetoSubmetidoNotificacao(
                projeto.getId(),
                projeto.getTitulo(),
                projeto.getInstituicao() != null ? projeto.getInstituicao().getNome() : null,
                projeto.getEmailProfessorResponsavel(),
                projeto.getCriadoEm() != null ? projeto.getCriadoEm().toLocalDate() : LocalDate.now());
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    notificacaoProjetoService.notificarProjetoSubmetido(dados);
                }
            });
        }

        /**
         * Agenda o e-mail pós-commit para o autor do projeto quando avaliado
         * (aprovado, devolvido para alterações ou recusado).
         */
        private void registrarNotificacaoAvaliacaoPosCommit(
            Projeto projeto,
            User professor,
            ProjetoEstado resultado,
            String motivo
        ) {
            registrarNotificacaoAvaliacaoPosCommit(projeto, professor, resultado, motivo, false);
        }

        private void registrarNotificacaoAvaliacaoPosCommit(
            Projeto projeto,
            User professor,
            ProjetoEstado resultado,
            String motivo,
            boolean estavaAprovado
        ) {
            if (notificacaoProjetoService == null) {
                return;
            }
            if (projeto.getAutor() == null || projeto.getAutor().getEmail() == null
                || projeto.getAutor().getEmail().isBlank()) {
                return;
            }
            if (!TransactionSynchronizationManager.isSynchronizationActive()) {
                log.warn("Sem sincronização de transação ativa: notificação de avaliação do projeto {} não será disparada",
                    projeto.getId());
                return;
            }
            ProjetoAvaliadoNotificacao dados = new ProjetoAvaliadoNotificacao(
                projeto.getId(),
                projeto.getTitulo(),
                projeto.getInstituicao() != null ? projeto.getInstituicao().getNome() : null,
                projeto.getAutor().getEmail(),
                projeto.getAutor().getNome(),
                professor != null ? professor.getNome() : null,
                resultado,
                motivo,
                estavaAprovado
            );
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    notificacaoProjetoService.notificarProjetoAvaliado(dados);
                }
            });
        }
    }
