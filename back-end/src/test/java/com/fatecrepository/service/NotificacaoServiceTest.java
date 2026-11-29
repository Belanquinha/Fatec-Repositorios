package com.fatecrepository.service;

import com.fatecrepository.dto.response.NotificacaoResponse;
import com.fatecrepository.dto.response.NotificacoesResumoResponse;
import com.fatecrepository.model.Notificacao;
import com.fatecrepository.model.Projeto;
import com.fatecrepository.model.TipoNotificacao;
import com.fatecrepository.model.User;
import com.fatecrepository.model.UserRole;
import com.fatecrepository.repository.NotificacaoRepository;
import com.fatecrepository.repository.UserRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Pageable;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@DisplayName("NotificacaoService — notificações internas")
class NotificacaoServiceTest {

    @Mock
    private NotificacaoRepository notificacaoRepository;

    @Mock
    private UserRepository userRepository;

    @InjectMocks
    private NotificacaoService service;

    @Test
    @DisplayName("Registra notificação para professor quando aluno submete projeto")
    void registraNotificacaoParaProfessorNaSubmissao() {
        User autor = new User();
        autor.setId(UUID.randomUUID());
        autor.setNome("Aluno Teste");
        autor.setEmail("aluno@aluno.cps.sp.gov.br");
        autor.setRole(UserRole.ALUNO);

        User professor = new User();
        professor.setId(UUID.randomUUID());
        professor.setEmail("prof@cps.sp.gov.br");
        professor.setRole(UserRole.PROFESSOR);

        Projeto projeto = new Projeto();
        projeto.setId(UUID.randomUUID());
        projeto.setTitulo("Sistema Acadêmico");
        projeto.setEmailProfessorResponsavel("prof@cps.sp.gov.br");
        projeto.setAutor(autor);

        when(userRepository.findByEmail("prof@cps.sp.gov.br")).thenReturn(Optional.of(professor));

        service.registrarProjetoSubmetido(projeto);

        ArgumentCaptor<Notificacao> captor = ArgumentCaptor.forClass(Notificacao.class);
        verify(notificacaoRepository).save(captor.capture());
        Notificacao salva = captor.getValue();
        assertThat(salva.getDestinatarioId()).isEqualTo(professor.getId());
        assertThat(salva.getDestinatarioEmail()).isEqualTo("prof@cps.sp.gov.br");
        assertThat(salva.getTipo()).isEqualTo(TipoNotificacao.PROJETO_SUBMETIDO);
        assertThat(salva.getProjetoId()).isEqualTo(projeto.getId());
        assertThat(salva.getMensagem()).contains("Aluno Teste").contains("Sistema Acadêmico");
        assertThat(salva.isLida()).isFalse();
    }

    @Test
    @DisplayName("Registra notificações para aluno na aprovação, devolução e recusa")
    void registraNotificacoesParaAlunoNaAvaliacao() {
        User autor = new User();
        autor.setId(UUID.randomUUID());
        autor.setNome("Maria Silva");
        autor.setEmail("maria@aluno.cps.sp.gov.br");
        autor.setRole(UserRole.ALUNO);

        Projeto projeto = new Projeto();
        projeto.setId(UUID.randomUUID());
        projeto.setTitulo("App Fatec");
        projeto.setAutor(autor);

        service.registrarProjetoAprovado(projeto);
        service.registrarProjetoDevolvido(projeto, "Adicionar print do sistema");
        service.registrarProjetoRejeitado(projeto, "Fora do escopo");

        ArgumentCaptor<Notificacao> captor = ArgumentCaptor.forClass(Notificacao.class);
        verify(notificacaoRepository, org.mockito.Mockito.times(3)).save(captor.capture());
        List<Notificacao> salvas = captor.getAllValues();

        assertThat(salvas.get(0).getTipo()).isEqualTo(TipoNotificacao.PROJETO_APROVADO);
        assertThat(salvas.get(0).getDestinatarioId()).isEqualTo(autor.getId());
        assertThat(salvas.get(1).getTipo()).isEqualTo(TipoNotificacao.PROJETO_DEVOLVIDO);
        assertThat(salvas.get(1).getMensagem()).contains("Adicionar print do sistema");
        assertThat(salvas.get(2).getTipo()).isEqualTo(TipoNotificacao.PROJETO_REJEITADO);
        assertThat(salvas.get(2).getMensagem()).contains("Fora do escopo");
    }

    @Test
    @DisplayName("Lista notificações e marca como lida corretamente")
    void listaEMarcaComoLida() {
        UUID userId = UUID.randomUUID();
        UUID notifId = UUID.randomUUID();
        Notificacao n = new Notificacao();
        n.setId(notifId);
        n.setDestinatarioId(userId);
        n.setDestinatarioEmail("maria@aluno.cps.sp.gov.br");
        n.setTipo(TipoNotificacao.PROJETO_APROVADO);
        n.setTitulo("Projeto aprovado!");
        n.setMensagem("Seu projeto foi aprovado.");
        n.setLida(false);
        n.setCriadoEm(LocalDateTime.now());

        when(notificacaoRepository.findParaUsuario(eq(userId), eq("maria@aluno.cps.sp.gov.br"), any(Pageable.class)))
            .thenReturn(List.of(n));
        when(notificacaoRepository.countNaoLidasParaUsuario(userId, "maria@aluno.cps.sp.gov.br"))
            .thenReturn(1L);

        NotificacoesResumoResponse resumo = service.listarDoUsuario(userId, "MARIA@ALUNO.CPS.SP.GOV.BR");
        assertThat(resumo.naoLidas()).isEqualTo(1L);
        assertThat(resumo.itens()).hasSize(1);

        when(notificacaoRepository.findByIdParaUsuario(notifId, userId, "maria@aluno.cps.sp.gov.br"))
            .thenReturn(Optional.of(n));
        when(notificacaoRepository.save(any(Notificacao.class))).thenAnswer(inv -> inv.getArgument(0));

        NotificacaoResponse marcada = service.marcarComoLida(notifId, userId, "maria@aluno.cps.sp.gov.br");
        assertThat(marcada.lida()).isTrue();
        assertThat(marcada.lidaEm()).isNotNull();
    }
}
