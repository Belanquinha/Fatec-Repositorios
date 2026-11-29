package com.fatecrepository.repository;

import com.fatecrepository.model.User;
import com.fatecrepository.model.UserRole;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface UserRepository extends JpaRepository<User, UUID> {
    Optional<User> findByEmail(String email);
    List<User> findByEmailIn(Collection<String> emails);
    List<User> findByRole(UserRole role);
    List<User> findTop10ByRoleAndNomeContainingIgnoreCaseOrderByNomeAsc(UserRole role, String nome);
}
