package com.lunesnow.lunesnowbackend.manager.websocket.model;

import com.lunesnow.lunesnowbackend.model.vo.UserVO;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 图片编辑响应消息
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class PictureEditResponseMessage {

    /**
     * 消息类型，例如 "INFO", "ERROR", "ENTER_EDIT", "EXIT_EDIT", "EDIT_ACTION"
     */
    private String type;

    /**
     * 信息
     */
    private String message;

    /**
     * 执行的编辑动作（单个操作）
     */
    private String editAction;

    /**
     * 批量操作列表（用于 BATCH 类型响应）
     */
    private List<String> editActions;

    /**
     * 用户信息
     */
    private UserVO user;
}