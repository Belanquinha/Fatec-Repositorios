package com.fatecrepository.model;

import jakarta.persistence.*;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(
    name = "notificacoes",
    indexes = {
        @Index(name = "idx_notificacoes_destinatario_id", columnList = "destinatario_id, criado_em"),
        @Index(name = "idx_notificacoes_destinatario_email", columnList = "destinatario_email, criado_em")
    }
)
@Data
@NoArgsConstructor
@AllArgsConstructor
public class Notificacao {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "destinatario_id", nullable = true)
    private UUID destinatarioId;

    @Column(name = "destinatario_email", nullable = true, length = 255)
    private String destinatarioEmail;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 40)
    private TipoNotificacao tipo;

    @Column(nullable = false, length = 200)
    private String titulo;

    @Column(nullable = false, length = 1000)
    private String mensagem;

    @Column(name = "projeto_id", nullable = true)
    private UUID projetoId;

    @Column(name = "projeto_titulo", nullable = true, length = 255)
    private String projetoTitulo;

    @Column(nullable = false)
    private boolean lida = false;

    @Column(name = "criado_em", nullable = false, updatable = false)
    private LocalDateTime criadoEm = LocalDateTime.now();

    @Column(name = "lida_em", nullable = true)
    private LocalDateTime lidaEm;
}
