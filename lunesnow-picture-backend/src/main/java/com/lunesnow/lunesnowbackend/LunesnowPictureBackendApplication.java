package com.lunesnow.lunesnowbackend;

import org.mybatis.spring.annotation.MapperScan;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.EnableAspectJAutoProxy;
import org.springframework.scheduling.annotation.EnableAsync;

@SpringBootApplication
@EnableAsync
@MapperScan("com.lunesnow.lunesnowbackend.mapper")
@EnableAspectJAutoProxy(exposeProxy = true)
public class LunesnowPictureBackendApplication {

    public static void main(String[] args) {
        SpringApplication.run(LunesnowPictureBackendApplication.class, args);
    }

}
