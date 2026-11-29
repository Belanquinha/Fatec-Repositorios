package com.fatecrepository.dto.request;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Schema(name = "AtualizarPerfilRequest", description = "Dados para atualização do perfil do usuário autenticado")
public class AtualizarPerfilRequest {

    @NotBlank(message = "O nome é obrigatório")
    @Size(min = 2, max = 50, message = "O nome deve ter entre 2 e 50 caracteres")
    @Schema(description = "Nome de exibição do usuário", example = "Maria Silva")
    private String nome;

    @Size(max = 250, message = "A descrição deve ter no máximo 250 caracteres")
    @Schema(description = "Descrição / bio do usuário (opcional, sem quebras de linha)", example = "Estudante de Desenvolvimento de Software Multiplataforma.")
    private String descricao;

    @Schema(description = "URL da foto de perfil (/uploads/... ou null para remover)")
    private String fotoUrl;
}
