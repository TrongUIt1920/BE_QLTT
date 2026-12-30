BEGIN TRY
    BEGIN TRANSACTION;

-- The SQL Server nonclustered key budget is 1700 bytes (850 UTF-16 code units).
-- Binary comparisons preserve case-sensitive OIDC identities. Reject trailing space padding.
CREATE TABLE [dbo].[users] (
    [id] UNIQUEIDENTIFIER NOT NULL CONSTRAINT [users_id_df] DEFAULT NEWID(),
    [issuer] NVARCHAR(340) COLLATE Latin1_General_100_BIN2 NOT NULL,
    [subject] NVARCHAR(510) COLLATE Latin1_General_100_BIN2 NOT NULL,
    [displayName] NVARCHAR(100),
    [createdAt] DATETIME2(3) NOT NULL CONSTRAINT [users_createdAt_df] DEFAULT GETUTCDATE(),
    CONSTRAINT [users_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [users_subject_nonempty] CHECK (LEN([subject]) > 0 AND DATALENGTH([subject]) = DATALENGTH(RTRIM([subject]))),
    CONSTRAINT [users_issuer_subject_key] UNIQUE NONCLUSTERED ([issuer], [subject])
);

CREATE TABLE [dbo].[tasks] (
    [id] UNIQUEIDENTIFIER NOT NULL CONSTRAINT [tasks_id_df] DEFAULT NEWID(),
    [ownerId] UNIQUEIDENTIFIER NOT NULL,
    [title] NVARCHAR(400) NOT NULL,
    [description] NVARCHAR(MAX),
    [status] NVARCHAR(12) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT [tasks_status_df] DEFAULT 'TODO',
    [version] INT NOT NULL CONSTRAINT [tasks_version_df] DEFAULT 1,
    [createdAt] DATETIME2(3) NOT NULL CONSTRAINT [tasks_createdAt_df] DEFAULT GETUTCDATE(),
    [updatedAt] DATETIME2(3) NOT NULL CONSTRAINT [tasks_updatedAt_df] DEFAULT GETUTCDATE(),
    CONSTRAINT [tasks_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [tasks_title_length] CHECK (LEN([title] COLLATE Latin1_General_100_CI_AS_SC) BETWEEN 1 AND 200),
    CONSTRAINT [tasks_description_length] CHECK (LEN([description] COLLATE Latin1_General_100_CI_AS_SC) <= 5000),
    CONSTRAINT [tasks_status_valid] CHECK ([status] IN ('TODO', 'IN_PROGRESS', 'DONE') AND DATALENGTH([status]) = DATALENGTH(RTRIM([status]))),
    CONSTRAINT [tasks_version_positive] CHECK ([version] > 0),
    CONSTRAINT [tasks_ownerId_fkey] FOREIGN KEY ([ownerId]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE CASCADE
);

CREATE NONCLUSTERED INDEX [tasks_ownerId_createdAt_id_idx] ON [dbo].[tasks]([ownerId], [createdAt] DESC, [id] DESC);
CREATE NONCLUSTERED INDEX [tasks_ownerId_status_createdAt_id_idx] ON [dbo].[tasks]([ownerId], [status], [createdAt] DESC, [id] DESC);

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
