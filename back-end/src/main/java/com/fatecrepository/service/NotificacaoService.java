package com.fatecrepository.service;

import com.fatecrepository.dto.response.NotificacaoResponse;
import com.fatecrepository.dto.response.NotificacoesResumoResponse;
import com.fatecrepository.exception.ResourceNotFoundException;
import com.fatecrepository.model.Notificacao;
import com.fatecrepository.model.Projeto;
import com.fatecrepository.model.TipoNotificacao;
import com.fatecrepository.model.User;
import com.fatecrepository.repository.NotificacaoRepository;
import com.fatecrepository.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class NotificacaoService {

    private static final int LIMITE_LISTAGEM = 30;
    private static final int TAMANHO_MAX_MOTIVO = 350;

    private final NotificacaoRepository notificacaoRepository;
    private final UserRepository userRepository;

    @Transactional(readOnly = true)
    public NotificacoesResumoResponse listarDoUsuario(UUID usuarioId, String email) {
        String emailNormalizado = normalizarEmail(email);
        List<NotificacaoResponse> itens = notificacaoRepository
            .findParaUsuario(usuarioId, emailNormalizado, PageRequest.of(0, LIMITE_LISTAGEM))
            .stream()
            .map(NotificacaoResponse::from)
            .toList();
        long naoLidas = notificacaoRepository.countNaoLidasParaUsuario(usuarioId, emailNormalizado);
        return new NotificacoesResumoResponse(naoLidas, itens);
    }

    @Transactional
    public NotificacaoResponse marcarComoLida(UUID notificacaoId, UUID usuarioId, String email) {
        String emailNormalizado = normalizarEmail(email);
        Notificacao notificacao = notificacaoRepository
            .findByIdParaUsuario(notificacaoId, usuarioId, emailNormalizado)
            .orElseThrow(() -> new ResourceNotFoundException("Notificação não encontrada"));
        if (!notificacao.isLida()) {
            notificacao.setLida(true);
            notificacao.setLidaEm(LocalDateTime.now());
            notificacao = notificacaoRepository.save(notificacao);
        }
        return NotificacaoResponse.from(notificacao);
    }

    @Transactional
    public int marcarTodasComoLidas(UUID usuarioId, String email) {
        String emailNormalizado = normalizarEmail(email);
        return notificacaoRepository.marcarTodasComoLidas(usuarioId, emailNormalizado, LocalDateTime.now());
    }

    @Transactional
    public void registrarProjetoSubmetido(Projeto projeto) {
        if (projeto == null || projeto.getEmailProfessorResponsavel() == null) {
            return;
        }
        String emailProfessor = normalizarEmail(projeto.getEmailProfessorResponsavel());
        UUID professorId = resolverUsuarioIdPorEmail(emailProfessor);
        String nomeAutor = projeto.getAutor() != null && projeto.getAutor().getNome() != null
            ? projeto.getAutor().getNome()
            : "Um aluno";

        criar(
            professorId,
            emailProfessor,
            TipoNotificacao.PROJETO_SUBMETIDO,
            "Novo projeto para avaliação",
            nomeAutor + " enviou o projeto \"" + projeto.getTitulo() + "\" para sua avaliação.",
            projeto
        );
    }

    @Transactional
    public void registrarProjetoReenviado(Projeto projeto) {
        if (projeto == null || projeto.getEmailProfessorResponsavel() == null) {
            return;
        }
        String emailProfessor = normalizarEmail(projeto.getEmailProfessorResponsavel());
        UUID professorId = resolverUsuarioIdPorEmail(emailProfessor);
        String nomeAutor = projeto.getAutor() != null && projeto.getAutor().getNome() != null
            ? projeto.getAutor().getNome()
            : "O autor";

        criar(
            professorId,
            emailProfessor,
            TipoNotificacao.PROJETO_REENVIADO,
            "Projeto reenviado para avaliação",
            nomeAutor + " ajustou e reenviou o projeto \"" + projeto.getTitulo() + "\" para sua avaliação.",
            projeto
        );
    }

    @Transactional
    public void registrarProjetoAprovado(Projeto projeto) {
        if (projeto == null || projeto.getAutor() == null) {
            return;
        }
        User autor = projeto.getAutor();
        criar(
            autor.getId(),
            normalizarEmail(autor.getEmail()),
            TipoNotificacao.PROJETO_APROVADO,
            "Projeto aprovado!",
            "Seu projeto \"" + projeto.getTitulo() + "\" foi aprovado e já está publicado no repositório.",
            projeto
        );
    }

    @Transactional
    public void registrarProjetoDevolvido(Projeto projeto, String motivo) {
        registrarProjetoDevolvido(projeto, motivo, false);
    }

    @Transactional
    public void registrarProjetoDevolvido(Projeto projeto, String motivo, boolean estavaAprovado) {
        if (projeto == null || projeto.getAutor() == null) {
            return;
        }
        User autor = projeto.getAutor();
        String complemento = formatarMotivo(motivo);
        String titulo = estavaAprovado
            ? "Requisição de mudança no projeto"
            : "Alterações solicitadas no projeto";
        String textoBase = estavaAprovado
            ? "O professor orientador devolveu seu projeto \"" + projeto.getTitulo() + "\" com uma requisição de mudança."
            : "Seu projeto \"" + projeto.getTitulo() + "\" foi devolvido para ajustes.";
        criar(
            autor.getId(),
            normalizarEmail(autor.getEmail()),
            TipoNotificacao.PROJETO_DEVOLVIDO,
            titulo,
            textoBase + complemento,
            projeto
        );
    }

    @Transactional
    public void registrarProjetoRejeitado(Projeto projeto, String motivo) {
        if (projeto == null || projeto.getAutor() == null) {
            return;
        }
        User autor = projeto.getAutor();
        String complemento = formatarMotivo(motivo);
        criar(
            autor.getId(),
            normalizarEmail(autor.getEmail()),
            TipoNotificacao.PROJETO_REJEITADO,
            "Projeto recusado",
            "Seu projeto \"" + projeto.getTitulo() + "\" foi recusado." + complemento,
            projeto
        );
    }

    private void criar(
        UUID destinatarioId,
        String destinatarioEmail,
        TipoNotificacao tipo,
        String titulo,
        String mensagem,
        Projeto projeto
    ) {
        if (destinatarioId == null && destinatarioEmail == null) {
            return;
        }
        Notificacao notificacao = new Notificacao();
        notificacao.setDestinatarioId(destinatarioId);
        notificacao.setDestinatarioEmail(destinatarioEmail);
        notificacao.setTipo(tipo);
        notificacao.setTitulo(truncar(titulo, 200));
        notificacao.setMensagem(truncar(mensagem, 1000));
        notificacao.setProjetoId(projeto != null ? projeto.getId() : null);
        notificacao.setProjetoTitulo(projeto != null ? truncar(projeto.getTitulo(), 255) : null);
        notificacao.setLida(false);
        notificacao.setCriadoEm(LocalDateTime.now());
        notificacaoRepository.save(notificacao);
    }

    private UUID resolverUsuarioIdPorEmail(String email) {
        if (email == null) {
            return null;
        }
        return userRepository.findByEmail(email)
            .map(User::getId)
            .orElse(null);
    }

    private static String normalizarEmail(String email) {
        if (email == null || email.isBlank()) {
            return null;
        }
        return email.trim().toLowerCase();
    }

    private static String formatarMotivo(String motivo) {
        if (motivo == null || motivo.isBlank()) {
            return "";
        }
        return " Motivo: " + truncar(motivo.trim(), TAMANHO_MAX_MOTIVO);
    }

    private static String truncar(String texto, int max) {
        if (texto == null || texto.length() <= max) {
            return texto;
        }
        return texto.substring(0, max - 3) + "...";
    }
}
