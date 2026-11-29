package com.fatecrepository.repository;

import com.fatecrepository.model.Notificacao;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface NotificacaoRepository extends JpaRepository<Notificacao, UUID> {

    @Query("""
        SELECT n FROM Notificacao n
        WHERE n.destinatarioId = :usuarioId
           OR (:email IS NOT NULL AND LOWER(n.destinatarioEmail) = LOWER(:email))
        ORDER BY n.criadoEm DESC
        """)
    List<Notificacao> findParaUsuario(
        @Param("usuarioId") UUID usuarioId,
        @Param("email") String email,
        Pageable pageable
    );

    @Query("""
        SELECT COUNT(n) FROM Notificacao n
        WHERE n.lida = false
          AND (
              n.destinatarioId = :usuarioId
              OR (:email IS NOT NULL AND LOWER(n.destinatarioEmail) = LOWER(:email))
          )
        """)
    long countNaoLidasParaUsuario(
        @Param("usuarioId") UUID usuarioId,
        @Param("email") String email
    );

    @Query("""
        SELECT n FROM Notificacao n
        WHERE n.id = :id
          AND (
              n.destinatarioId = :usuarioId
              OR (:email IS NOT NULL AND LOWER(n.destinatarioEmail) = LOWER(:email))
          )
        """)
    Optional<Notificacao> findByIdParaUsuario(
        @Param("id") UUID id,
        @Param("usuarioId") UUID usuarioId,
        @Param("email") String email
    );

    @Modifying
    @Query("""
        UPDATE Notificacao n
        SET n.lida = true, n.lidaEm = :agora
        WHERE n.lida = false
          AND (
              n.destinatarioId = :usuarioId
              OR (:email IS NOT NULL AND LOWER(n.destinatarioEmail) = LOWER(:email))
          )
        """)
    int marcarTodasComoLidas(
        @Param("usuarioId") UUID usuarioId,
        @Param("email") String email,
        @Param("agora") LocalDateTime agora
    );

    @Modifying
    @Query("""
        DELETE FROM Notificacao n
        WHERE n.destinatarioId = :usuarioId
           OR (:email IS NOT NULL AND LOWER(n.destinatarioEmail) = LOWER(:email))
        """)
    void deleteParaUsuario(
        @Param("usuarioId") UUID usuarioId,
        @Param("email") String email
    );
}
