package com.fatecrepository.security;

import lombok.extern.slf4j.Slf4j;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.Arrays;
import java.util.List;

@Slf4j
@Configuration
@EnableWebSecurity
@EnableMethodSecurity
@RequiredArgsConstructor
public class SecurityConfig {

    private final JwtAuthenticationFilter jwtAuthenticationFilter;
    private final CustomUserDetailsService customUserDetailsService;

    /**
     * Vem de {@code app.cors.allowed-origins} (ver application.yml). Antes a lista
     * vivia hardcoded aqui, o que obrigava a recompilar o Java para trocar a porta
     * do front — a mudança mais comum durante o desenvolvimento.
     *
     * <p>String separada por vírgula vira List&lt;String&gt; automaticamente.
     */
    @Value("${app.cors.allowed-origins}")
    private List<String> allowedOrigins;

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        log.info("Configurando security filter chain com autenticação JWT");

        http
            .csrf(csrf -> csrf.disable())
            .cors(cors -> cors.configurationSource(corsConfigurationSource()))
            .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .userDetailsService(customUserDetailsService)
            .authorizeHttpRequests(authz -> authz
                .requestMatchers(HttpMethod.POST, "/auth/**").permitAll()
                .requestMatchers(HttpMethod.GET, "/cursos", "/cursos/**").permitAll()
                .requestMatchers(HttpMethod.GET, "/instituicoes/**").permitAll()
                .requestMatchers(HttpMethod.GET, "/usuarios/*/perfil").permitAll()
                .requestMatchers(HttpMethod.POST, "/instituicoes/**").hasRole("ADMIN")
                .requestMatchers(HttpMethod.PUT, "/instituicoes/**").hasRole("ADMIN")
                .requestMatchers(HttpMethod.DELETE, "/instituicoes/**").hasRole("ADMIN")
                .requestMatchers(HttpMethod.GET, "/uploads/**").permitAll()
                .requestMatchers(HttpMethod.POST, "/uploads").authenticated()
                .requestMatchers(HttpMethod.POST, "/jogos/upload").hasAnyRole("ALUNO", "PROFESSOR")
                .requestMatchers(HttpMethod.GET, "/jogos/sessoes/**").permitAll()
                .requestMatchers(HttpMethod.POST, "/projetos/*/sessao-jogo").permitAll()
                .requestMatchers(HttpMethod.GET, "/professores/me/instituicoes").hasRole("PROFESSOR")
                .requestMatchers(HttpMethod.PUT, "/professores/me/instituicoes").hasRole("PROFESSOR")
                // LGPD: autocomplete de professor exige sessão (lista só id+nome via ?q,
                // e-mail só no detalhe do selecionado) — nunca dump público em massa.
                .requestMatchers(HttpMethod.GET, "/professores/**").authenticated()
                // Submissão é de aluno e professor. ADMIN é gestão do catálogo
                // (CRUD de instituições) e não tem fluxo de publicação — barra
                // aqui e não só no front (NFR2: o papel nunca vem do cliente).
                .requestMatchers(HttpMethod.POST, "/projetos").hasAnyRole("ALUNO", "PROFESSOR")
                .requestMatchers(HttpMethod.GET, "/projetos/pendentes").hasRole("PROFESSOR")
                .requestMatchers(HttpMethod.GET, "/projetos/meus").authenticated()
                // Estar antes do matcher genérico GET /projetos/** permitAll é o que
                // impede a lista de removidos (e o PII dela) de virar pública.
                .requestMatchers(HttpMethod.GET, "/projetos/removidos").authenticated()
                .requestMatchers(HttpMethod.DELETE, "/projetos/**").authenticated()
                .requestMatchers(HttpMethod.POST, "/projetos/*/reverter").authenticated()
                // Edição/reenvio (fase 2): autenticado; a autoria é conferida no serviço.
                .requestMatchers(HttpMethod.PUT, "/projetos/**").authenticated()
                .requestMatchers(HttpMethod.PATCH, "/projetos/**").hasRole("PROFESSOR")
                .requestMatchers(HttpMethod.GET, "/projetos/**").permitAll()
                // Perfil próprio e exclusão da própria conta (§4.6): autenticado; só a própria conta
                // porque o id vem do token, não da URL.
                .requestMatchers(HttpMethod.GET, "/usuarios/me").authenticated()
                .requestMatchers(HttpMethod.PUT, "/usuarios/me").authenticated()
                .requestMatchers(HttpMethod.DELETE, "/usuarios/me").authenticated()
                .requestMatchers("/swagger-ui/**", "/v3/api-docs/**", "/swagger-ui.html", "/v3/api-docs").permitAll()
                .requestMatchers("/error").permitAll()
                // Fail-closed: o que não for explicitamente listado exige sessão. Com
                // permitAll() aqui, qualquer controller novo — até uma linha esquecida numa
                // revisão — nascia público. As rotas públicas do produto (catálogo, documentação,
                // upload servido, Swagger) estão todas listadas acima; o resto é de usuário
                // logado por padrão, que é o que o produto de fato permite.
                .anyRequest().authenticated()
            )
            .exceptionHandling(exceptions -> exceptions
                .authenticationEntryPoint((request, response, authException) -> {
                    log.warn("Authentication failed for request: {}", request.getRequestURI());
                    response.setStatus(HttpStatus.UNAUTHORIZED.value());
                    response.setContentType("application/json");
                    response.getWriter().write("{\"codigo\": 401, \"mensagem\": \"Não autorizado\"}");
                })
                .accessDeniedHandler((request, response, accessDeniedException) -> {
                    log.warn("Access denied for request: {}", request.getRequestURI());
                    response.setStatus(HttpStatus.FORBIDDEN.value());
                    response.setContentType("application/json");
                    response.getWriter().write("{\"codigo\": 403, \"mensagem\": \"Acesso negado\"}");
                })
            )
            .addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class);

        return http.build();
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration configuration = new CorsConfiguration();
        log.info("Origens liberadas no CORS: {}", allowedOrigins);
        configuration.setAllowedOrigins(allowedOrigins);
        configuration.setAllowedMethods(Arrays.asList("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(Arrays.asList("*"));
        configuration.setAllowCredentials(true);
        configuration.setMaxAge(3600L);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", configuration);
        return source;
    }
}
