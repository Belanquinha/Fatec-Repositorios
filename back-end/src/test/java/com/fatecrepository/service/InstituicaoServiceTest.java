package com.fatecrepository.service;

import com.fatecrepository.dto.response.PerfilInstituicaoResponse;
import com.fatecrepository.exception.ResourceNotFoundException;
import com.fatecrepository.mapper.ResponseMapper;
import com.fatecrepository.model.*;
import com.fatecrepository.repository.InstituicaoCursoRepository;
import com.fatecrepository.repository.InstituicaoRepository;
import com.fatecrepository.repository.ProjetoRepository;
import com.fatecrepository.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;

import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class InstituicaoServiceTest {

    @Mock
    private InstituicaoRepository instituicaoRepository;

    @Mock
    private InstituicaoCursoRepository instituicaoCursoRepository;

    @Mock
    private ProjetoRepository projetoRepository;

    @Mock
    private UserRepository userRepository;

    @Spy
    private ResponseMapper responseMapper = new ResponseMapper();

    @InjectMocks
    private InstituicaoService instituicaoService;

    private Instituicao fatec;
    private Curso curso;
    private Projeto projeto;

    @BeforeEach
    void setUp() {
        fatec = new Instituicao();
        fatec.setId(UUID.randomUUID());
        fatec.setNome("Fatec Sorocaba");
        fatec.setCodigoUnidade("003");
        fatec.setCidade("Sorocaba");
        fatec.setAtivo(true);

        curso = new Curso();
        curso.setId(UUID.randomUUID());
        curso.setNome("Fabricação Mecânica");

        User autor = new User();
        autor.setId(UUID.randomUUID());
        autor.setNome("Aluno Sorocaba");

        projeto = new Projeto();
        projeto.setId(UUID.randomUUID());
        projeto.setTitulo("Projeto Mecânica");
        projeto.setEstado(ProjetoEstado.APROVADO);
        projeto.setInstituicao(fatec);
        projeto.setCurso(curso);
        projeto.setAutor(autor);
    }

    @Test
    @DisplayName("Deve retornar perfil público da instituição com cursos e projetos aprovados paginados")
    void deveRetornarPerfilInstituicao() {
        Pageable pageableEsperado = PageRequest.of(0, InstituicaoService.TAMANHO_PAGINA_PADRAO);
        when(instituicaoRepository.findById(fatec.getId())).thenReturn(Optional.of(fatec));
        when(instituicaoCursoRepository.buscarCursosAtivosPorInstituicao(fatec.getId())).thenReturn(List.of(curso));
        when(projetoRepository.findByInstituicaoIdAndEstadoOrderByCriadoEmDesc(
            fatec.getId(), ProjetoEstado.APROVADO, pageableEsperado))
            .thenReturn(new PageImpl<>(List.of(projeto), pageableEsperado, 1));

        PerfilInstituicaoResponse perfil = instituicaoService.obterPerfil(fatec.getId());

        assertNotNull(perfil);
        assertEquals(fatec.getId(), perfil.getId());
        assertEquals("Fatec Sorocaba", perfil.getNome());
        assertEquals(1, perfil.getCursos().size());
        assertEquals("Fabricação Mecânica", perfil.getCursos().get(0).getNome());
        assertEquals(1, perfil.getProjetos().size());
        assertEquals("Projeto Mecânica", perfil.getProjetos().get(0).getTitulo());
        assertEquals(0, perfil.getPaginaAtual());
        assertEquals(InstituicaoService.TAMANHO_PAGINA_PADRAO, perfil.getTamanhoPagina());
        assertEquals(1, perfil.getTotalProjetos());
        assertEquals(1, perfil.getTotalPaginas());
        assertEquals(1, perfil.getTotalProjetosInstituicao());
    }

    @Test
    @DisplayName("Deve limitar page e size dentro dos limites permitidos e filtrar por curso")
    void deveLimitarPaginacaoEFiltrarPorCurso() {
        when(instituicaoRepository.findById(fatec.getId())).thenReturn(Optional.of(fatec));
        when(instituicaoCursoRepository.buscarCursosAtivosPorInstituicao(fatec.getId())).thenReturn(List.of(curso));
        when(projetoRepository.findByInstituicaoIdAndEstadoAndCursoIdOrderByCriadoEmDesc(
            eq(fatec.getId()), eq(ProjetoEstado.APROVADO), eq(curso.getId()), any(Pageable.class)))
            .thenAnswer(inv -> {
                Pageable p = inv.getArgument(3);
                return new PageImpl<>(List.of(projeto), p, 1);
            });
        when(projetoRepository.countByInstituicaoIdAndEstado(fatec.getId(), ProjetoEstado.APROVADO))
            .thenReturn(5L);

        PerfilInstituicaoResponse perfil = instituicaoService.obterPerfil(fatec.getId(), -2, 999, curso.getId());

        ArgumentCaptor<Pageable> captor = ArgumentCaptor.forClass(Pageable.class);
        verify(projetoRepository).findByInstituicaoIdAndEstadoAndCursoIdOrderByCriadoEmDesc(
            eq(fatec.getId()), eq(ProjetoEstado.APROVADO), eq(curso.getId()), captor.capture());

        assertEquals(0, captor.getValue().getPageNumber());
        assertEquals(InstituicaoService.TAMANHO_PAGINA_MAXIMO, captor.getValue().getPageSize());
        assertEquals(1, perfil.getTotalProjetos());
        assertEquals(5, perfil.getTotalProjetosInstituicao());
    }

    @Test
    @DisplayName("Deve enriquecer professores em lote sem N+1 e sanitizar e-mail por LGPD")
    void deveEnriquecerProfessoresEmLoteESanitizarEmail() {
        User professor = new User();
        professor.setId(UUID.randomUUID());
        professor.setNome("Prof. Ana Silva");
        professor.setEmail("ana.silva@cps.sp.gov.br");
        professor.setRole(UserRole.PROFESSOR);

        projeto.setEmailProfessorResponsavel("ana.silva@cps.sp.gov.br");

        Pageable pageable = PageRequest.of(0, 12);
        when(instituicaoRepository.findById(fatec.getId())).thenReturn(Optional.of(fatec));
        when(instituicaoCursoRepository.buscarCursosAtivosPorInstituicao(fatec.getId())).thenReturn(List.of(curso));
        when(projetoRepository.findByInstituicaoIdAndEstadoOrderByCriadoEmDesc(
            fatec.getId(), ProjetoEstado.APROVADO, pageable))
            .thenReturn(new PageImpl<>(List.of(projeto), pageable, 1));
        when(userRepository.findByEmailIn(Set.of("ana.silva@cps.sp.gov.br"))).thenReturn(List.of(professor));

        PerfilInstituicaoResponse perfil = instituicaoService.obterPerfil(fatec.getId(), 0, 12, null);

        verify(userRepository, times(1)).findByEmailIn(Set.of("ana.silva@cps.sp.gov.br"));
        verify(userRepository, never()).findByEmail(any());
        assertEquals("Prof. Ana Silva", perfil.getProjetos().get(0).getNomeProfessorResponsavel());
        assertEquals(professor.getId(), perfil.getProjetos().get(0).getProfessorResponsavelId());
        assertNull(perfil.getProjetos().get(0).getEmailProfessorResponsavel());
    }

    @Test
    @DisplayName("Deve lançar ResourceNotFoundException quando instituição não for encontrada")
    void deveLancarExceptionQuandoInstituicaoNaoEncontrada() {
        UUID idInexistente = UUID.randomUUID();
        when(instituicaoRepository.findById(idInexistente)).thenReturn(Optional.empty());

        assertThrows(ResourceNotFoundException.class, () -> instituicaoService.obterPerfil(idInexistente));
    }
}
