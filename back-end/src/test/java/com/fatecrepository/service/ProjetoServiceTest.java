package com.fatecrepository.service;

import com.fatecrepository.dto.request.IntegranteRequest;
import com.fatecrepository.dto.request.ProjetoCreateRequest;
import com.fatecrepository.dto.response.ProjetoResponse;
import com.fatecrepository.exception.BadRequestException;
import com.fatecrepository.exception.ResourceNotFoundException;
import com.fatecrepository.mapper.ResponseMapper;
import com.fatecrepository.model.*;
import com.fatecrepository.repository.CursoRepository;
import com.fatecrepository.repository.InstituicaoCursoRepository;
import com.fatecrepository.repository.InstituicaoRepository;
import com.fatecrepository.repository.ProjetoRepository;
import com.fatecrepository.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ProjetoServiceTest {

    @Mock
    private ProjetoRepository projetoRepository;

    @Mock
    private InstituicaoRepository instituicaoRepository;

    @Mock
    private CursoRepository cursoRepository;

    @Mock
    private InstituicaoCursoRepository instituicaoCursoRepository;

    @Mock
    private UserRepository userRepository;

    @Spy
    private ResponseMapper responseMapper = new ResponseMapper();

    @InjectMocks
    private ProjetoService projetoService;

    private User autor;
    private Instituicao instituicao;
    private Curso curso;

    @BeforeEach
    void setUp() {
        autor = new User();
        autor.setId(UUID.randomUUID());
        autor.setNome("Aluno Gabriel");
        autor.setEmail("gabriel@aluno.cps.sp.gov.br");
        autor.setRole(UserRole.ALUNO);

        instituicao = new Instituicao();
        instituicao.setId(UUID.randomUUID());
        instituicao.setNome("Fatec Ipiranga");
        instituicao.setCodigoUnidade("001");
        instituicao.setAtivo(true);

        curso = new Curso();
        curso.setId(UUID.randomUUID());
        curso.setNome("Análise e Desenvolvimento de Sistemas");
        curso.setAtivo(true);
    }

    @Test
    @DisplayName("Deve criar projeto com sucesso no estado AGUARDANDO_APROVACAO e curso vinculado")
    void deveCriarProjetoComSucessoNoEstadoAguardandoAprovacao() {
        UUID autorId = autor.getId();
        UUID instituicaoId = instituicao.getId();
        UUID cursoId = curso.getId();

        ProjetoCreateRequest request = new ProjetoCreateRequest();
        request.setTitulo("Plataforma de Repositório Fatec");
        request.setDescricaoCurta("Sistema para catalogar TCCs e projetos integradores.");
        request.setConteudoEditorJs("{\"blocks\":[]}");
        request.setLinkRepositorio("https://github.com/fatec/repo");
        request.setImagemCapaUrl("/uploads/capa.jpg");
        request.setPalavrasChave(List.of("Java", "Angular", "TCC"));
        request.setInstituicaoId(instituicaoId);
        request.setCursoId(cursoId);
        request.setEmailProfessorResponsavel("PROFESSOR@CPS.SP.GOV.BR");
        request.setIntegrantes(List.of(
            new IntegranteRequest("Gabriel Belan", "https://linkedin.com/in/gabriel"),
            new IntegranteRequest("Maria Silva", "https://linkedin.com/in/maria")
        ));

        when(userRepository.findById(autorId)).thenReturn(Optional.of(autor));
        when(instituicaoRepository.findById(instituicaoId)).thenReturn(Optional.of(instituicao));
        when(cursoRepository.findById(cursoId)).thenReturn(Optional.of(curso));
        when(instituicaoCursoRepository.existsByInstituicaoIdAndCursoId(instituicaoId, cursoId)).thenReturn(true);
        when(projetoRepository.save(any(Projeto.class))).thenAnswer(invocation -> {
            Projeto p = invocation.getArgument(0);
            p.setId(UUID.randomUUID());
            return p;
        });

        ProjetoResponse response = projetoService.criar(request, autorId);

        assertNotNull(response);
        assertNotNull(response.getId());
        assertEquals("Plataforma de Repositório Fatec", response.getTitulo());
        assertEquals("AGUARDANDO_APROVACAO", response.getEstado());
        assertEquals("professor@cps.sp.gov.br", response.getEmailProfessorResponsavel());
        assertEquals(2, response.getIntegrantes().size());
        assertEquals("Fatec Ipiranga", response.getInstituicaoNome());
        assertEquals(cursoId, response.getCursoId());
        assertEquals("Análise e Desenvolvimento de Sistemas", response.getCursoNome());
        assertEquals("Aluno Gabriel", response.getAutorNome());

        verify(projetoRepository, times(1)).save(any(Projeto.class));
    }

    @Test
    @DisplayName("Deve lançar ResourceNotFoundException quando instituição não existir")
    void deveLancarExcecaoQuandoInstituicaoNaoExistir() {
        UUID autorId = autor.getId();
        UUID instituicaoId = UUID.randomUUID();

        ProjetoCreateRequest request = new ProjetoCreateRequest();
        request.setTitulo("Projeto Teste");
        request.setDescricaoCurta("Desc");
        request.setInstituicaoId(instituicaoId);
        request.setCursoId(curso.getId());
        request.setEmailProfessorResponsavel("prof@cps.sp.gov.br");
        request.setIntegrantes(List.of(new IntegranteRequest("Aluno", null)));

        when(userRepository.findById(autorId)).thenReturn(Optional.of(autor));
        when(instituicaoRepository.findById(instituicaoId)).thenReturn(Optional.empty());

        assertThrows(ResourceNotFoundException.class, () -> projetoService.criar(request, autorId));
        verify(projetoRepository, never()).save(any());
    }

    @Test
    @DisplayName("Deve lançar BadRequestException quando instituição estiver inativa")
    void deveLancarExcecaoQuandoInstituicaoInativa() {
        UUID autorId = autor.getId();
        UUID instituicaoId = instituicao.getId();
        instituicao.setAtivo(false);

        ProjetoCreateRequest request = new ProjetoCreateRequest();
        request.setTitulo("Projeto Teste");
        request.setDescricaoCurta("Desc");
        request.setInstituicaoId(instituicaoId);
        request.setCursoId(curso.getId());
        request.setEmailProfessorResponsavel("prof@cps.sp.gov.br");
        request.setIntegrantes(List.of(new IntegranteRequest("Aluno", null)));

        when(userRepository.findById(autorId)).thenReturn(Optional.of(autor));
        when(instituicaoRepository.findById(instituicaoId)).thenReturn(Optional.of(instituicao));

        assertThrows(BadRequestException.class, () -> projetoService.criar(request, autorId));
        verify(projetoRepository, never()).save(any());
    }

    @Test
    @DisplayName("Deve lançar BadRequestException quando curso não for oferecido pela instituição")
    void deveLancarExcecaoQuandoCursoNaoPertencerAInstituicao() {
        UUID autorId = autor.getId();
        UUID instituicaoId = instituicao.getId();
        UUID cursoId = curso.getId();

        ProjetoCreateRequest request = new ProjetoCreateRequest();
        request.setTitulo("Projeto Teste");
        request.setDescricaoCurta("Desc");
        request.setInstituicaoId(instituicaoId);
        request.setCursoId(cursoId);
        request.setEmailProfessorResponsavel("prof@cps.sp.gov.br");
        request.setIntegrantes(List.of(new IntegranteRequest("Aluno", null)));

        when(userRepository.findById(autorId)).thenReturn(Optional.of(autor));
        when(instituicaoRepository.findById(instituicaoId)).thenReturn(Optional.of(instituicao));
        when(cursoRepository.findById(cursoId)).thenReturn(Optional.of(curso));
        when(instituicaoCursoRepository.existsByInstituicaoIdAndCursoId(instituicaoId, cursoId)).thenReturn(false);

        assertThrows(BadRequestException.class, () -> projetoService.criar(request, autorId));
        verify(projetoRepository, never()).save(any());
    }

    @Test
    @DisplayName("Deve lançar BadRequestException quando nenhum integrante for fornecido")
    void deveLancarExcecaoQuandoNenhumIntegranteFornecido() {
        UUID autorId = autor.getId();
        UUID instituicaoId = instituicao.getId();
        UUID cursoId = curso.getId();

        ProjetoCreateRequest request = new ProjetoCreateRequest();
        request.setTitulo("Projeto Teste");
        request.setDescricaoCurta("Desc");
        request.setInstituicaoId(instituicaoId);
        request.setCursoId(cursoId);
        request.setEmailProfessorResponsavel("prof@cps.sp.gov.br");
        request.setIntegrantes(Collections.emptyList());

        when(userRepository.findById(autorId)).thenReturn(Optional.of(autor));
        when(instituicaoRepository.findById(instituicaoId)).thenReturn(Optional.of(instituicao));
        when(cursoRepository.findById(cursoId)).thenReturn(Optional.of(curso));
        when(instituicaoCursoRepository.existsByInstituicaoIdAndCursoId(instituicaoId, cursoId)).thenReturn(true);

        assertThrows(BadRequestException.class, () -> projetoService.criar(request, autorId));
        verify(projetoRepository, never()).save(any());
    }

    @Test
    @DisplayName("Deve lançar BadRequestException quando exceder 4 palavras-chave")
    void deveLancarExcecaoQuandoExcederLimiteDePalavrasChave() {
        UUID autorId = autor.getId();
        UUID instituicaoId = instituicao.getId();
        UUID cursoId = curso.getId();

        ProjetoCreateRequest request = new ProjetoCreateRequest();
        request.setTitulo("Projeto Teste");
        request.setDescricaoCurta("Desc");
        request.setInstituicaoId(instituicaoId);
        request.setCursoId(cursoId);
        request.setEmailProfessorResponsavel("prof@cps.sp.gov.br");
        request.setPalavrasChave(List.of("Java", "Angular", "IA", "TCC", "Extra"));
        request.setIntegrantes(List.of(new IntegranteRequest("Aluno", "aluno@fatec.sp.gov.br")));

        when(userRepository.findById(autorId)).thenReturn(Optional.of(autor));
        when(instituicaoRepository.findById(instituicaoId)).thenReturn(Optional.of(instituicao));
        when(cursoRepository.findById(cursoId)).thenReturn(Optional.of(curso));
        when(instituicaoCursoRepository.existsByInstituicaoIdAndCursoId(instituicaoId, cursoId)).thenReturn(true);

        assertThrows(BadRequestException.class, () -> projetoService.criar(request, autorId));
        verify(projetoRepository, never()).save(any());
    }

    @Test
    @DisplayName("Deve aceitar e-mail como contato do integrante e rejeitar formato inválido")
    void deveValidarContatoIntegranteEmailOuLinkedin() {
        UUID autorId = autor.getId();
        UUID instituicaoId = instituicao.getId();
        UUID cursoId = curso.getId();

        ProjetoCreateRequest requestInvalido = new ProjetoCreateRequest();
        requestInvalido.setTitulo("Projeto Teste");
        requestInvalido.setDescricaoCurta("Desc");
        requestInvalido.setInstituicaoId(instituicaoId);
        requestInvalido.setCursoId(cursoId);
        requestInvalido.setEmailProfessorResponsavel("prof@cps.sp.gov.br");
        requestInvalido.setIntegrantes(List.of(new IntegranteRequest("Aluno", "texto-sem-formato")));

        when(userRepository.findById(autorId)).thenReturn(Optional.of(autor));
        when(instituicaoRepository.findById(instituicaoId)).thenReturn(Optional.of(instituicao));
        when(cursoRepository.findById(cursoId)).thenReturn(Optional.of(curso));
        when(instituicaoCursoRepository.existsByInstituicaoIdAndCursoId(instituicaoId, cursoId)).thenReturn(true);

        assertThrows(BadRequestException.class, () -> projetoService.criar(requestInvalido, autorId));

        ProjetoCreateRequest requestEmail = new ProjetoCreateRequest();
        requestEmail.setTitulo("Projeto Email");
        requestEmail.setDescricaoCurta("Desc");
        requestEmail.setInstituicaoId(instituicaoId);
        requestEmail.setCursoId(cursoId);
        requestEmail.setEmailProfessorResponsavel("prof@cps.sp.gov.br");
        requestEmail.setPalavrasChave(List.of("Java", "Angular", "IA", "TCC"));
        requestEmail.setIntegrantes(List.of(new IntegranteRequest("Aluno", "aluno@fatec.sp.gov.br")));

        when(projetoRepository.save(any(Projeto.class))).thenAnswer(invocation -> {
            Projeto p = invocation.getArgument(0);
            p.setId(UUID.randomUUID());
            return p;
        });

        ProjetoResponse resp = projetoService.criar(requestEmail, autorId);
        assertEquals("aluno@fatec.sp.gov.br", resp.getIntegrantes().get(0).getLinkLinkedin());
        assertEquals(4, resp.getPalavrasChave().size());
    }

    @Test
    @DisplayName("Professor orientador pode devolver projeto já APROVADO para ALTERACOES_SOLICITADAS")
    void devePermitirOrientadorDevolverProjetoJaAprovado() {
        UUID projetoId = UUID.randomUUID();
        UUID professorId = UUID.randomUUID();

        User professor = new User();
        professor.setId(professorId);
        professor.setNome("Prof. Carlos");
        professor.setEmail("carlos@cps.sp.gov.br");
        professor.setRole(UserRole.PROFESSOR);

        Projeto aprovado = new Projeto();
        aprovado.setId(projetoId);
        aprovado.setTitulo("Projeto Publicado");
        aprovado.setEstado(ProjetoEstado.APROVADO);
        aprovado.setEmailProfessorResponsavel("carlos@cps.sp.gov.br");
        aprovado.setAutor(autor);
        aprovado.setInstituicao(instituicao);
        aprovado.setCurso(curso);

        when(projetoRepository.findById(projetoId)).thenReturn(Optional.of(aprovado));
        when(userRepository.findById(professorId)).thenReturn(Optional.of(professor));
        when(userRepository.findByEmail("carlos@cps.sp.gov.br")).thenReturn(Optional.of(professor));
        when(projetoRepository.save(any(Projeto.class))).thenAnswer(inv -> inv.getArgument(0));

        ProjetoResponse resp = projetoService.devolver(
            projetoId,
            professorId,
            "Atualize o link do vídeo demonstrativo."
        );

        assertEquals("ALTERACOES_SOLICITADAS", resp.getEstado());
        assertEquals("Atualize o link do vídeo demonstrativo.", resp.getMotivoDevolucao());
        assertNotNull(resp.getDevolvidoEm());
        assertEquals(professorId, aprovado.getDevolvidoPorId());
    }

    @Test
    @DisplayName("Aprovar projeto limpa motivoDevolucao anterior para não vazar na vitrine")
    void aprovarLimpaMotivoDevolucaoAnterior() {
        UUID projetoId = UUID.randomUUID();
        UUID professorId = UUID.randomUUID();

        User professor = new User();
        professor.setId(professorId);
        professor.setNome("Prof. Carlos");
        professor.setEmail("carlos@cps.sp.gov.br");
        professor.setRole(UserRole.PROFESSOR);

        Projeto reenviado = new Projeto();
        reenviado.setId(projetoId);
        reenviado.setTitulo("Projeto Reenviado");
        reenviado.setEstado(ProjetoEstado.REENVIADO);
        reenviado.setMotivoDevolucao("Ajuste anterior já corrigido");
        reenviado.setEmailProfessorResponsavel("carlos@cps.sp.gov.br");
        reenviado.setAutor(autor);
        reenviado.setInstituicao(instituicao);
        reenviado.setCurso(curso);

        when(projetoRepository.findById(projetoId)).thenReturn(Optional.of(reenviado));
        when(userRepository.findById(professorId)).thenReturn(Optional.of(professor));
        when(userRepository.findByEmail("carlos@cps.sp.gov.br")).thenReturn(Optional.of(professor));
        when(projetoRepository.save(any(Projeto.class))).thenAnswer(inv -> inv.getArgument(0));

        ProjetoResponse resp = projetoService.aprovar(projetoId, professorId);

        assertEquals("APROVADO", resp.getEstado());
        assertNull(resp.getMotivoDevolucao());
    }
}
