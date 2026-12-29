import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import redisClient from '../../redisClient.js';

const TIME_LIMITS = {
    minutes: 1440,
    hours: 168,
    days: 365,
    weeks: 52
};

export default {
    data: new SlashCommandBuilder()
        .setName('remindme')
        .setDescription('Set a reminder.')
        .addStringOption(option =>
            option.setName('text')
                .setDescription('What should I remind you about?')
                // The reminder must fit in the 2000 characters of a Discord message.
                .setMaxLength(1900)
                .setRequired(true))
        .addIntegerOption(option =>
            option.setName('time')
                .setDescription('Amount of time')
                .setRequired(true)
                .setMinValue(1))
        .addStringOption(option =>
            option.setName('unit')
                .setDescription('Minutes, hours, days, or weeks?')
                .setRequired(true)
                .addChoices(
                    { name: 'Minutes', value: 'minutes' },
                    { name: 'Hours', value: 'hours' },
                    { name: 'Days', value: 'days' },
                    { name: 'Weeks', value: 'weeks' }
                )),
    async run(interaction) {
        try {
            const timeAmount = interaction.options.getInteger('time');
            const timeUnit = interaction.options.getString('unit');
            const userId = interaction.user.id;
            const channel = interaction.channel;
            const text = interaction.options.getString('text');

            if (!channel.permissionsFor(channel.guild.members.me).has('ViewChannel') || !channel.permissionsFor(channel.guild.members.me).has('SendMessages')) {
                return await interaction.reply({
                    content: '❌ I cannot send messages in this channel. Please check my permissions.',
                    flags: MessageFlags.Ephemeral
                });
            }
            if (timeAmount > TIME_LIMITS[timeUnit]) {
                return await interaction.reply({
                    content: `❌ You cannot set a reminder for more than ${TIME_LIMITS[timeUnit]} ${timeUnit}!`,
                    flags: MessageFlags.Ephemeral
                });
            }

            const msMultiplier = {
                minutes: 60 * 1000,
                hours: 60 * 60 * 1000,
                days: 24 * 60 * 60 * 1000,
                weeks: 7 * 24 * 60 * 60 * 1000
            };

            const ms = timeAmount * msMultiplier[timeUnit];
            const reminderTime = Date.now() + ms;

            const reminder = {
                text,
                userId,
                reminderTime,
                channelId: interaction.channelId
            };

            // Answer first: if Discord does not accept it, nothing is stored.
            // It also gives Redis more than the 3 seconds that Discord allows.
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });

            // reminders.js reads it back and sends it when it is due.
            const key = `reminder:${userId}:${reminderTime}`;
            await redisClient.hSet(key, reminder);

            const timeString = `${timeAmount} ${timeUnit}`;
            try {
                await interaction.editReply({ content: `✅ I will remind you about ${text} in ${timeString}` });
            } catch (error) {
                // The person did not see a confirmation, so do not surprise them later.
                await redisClient.del(key);
                throw error;
            }
        } catch (error) {
            console.error('Error setting reminder:', error);
            const content = '❌ An error occurred while setting the reminder.';
            if (interaction.deferred) await interaction.editReply({ content });
            else await interaction.reply({ content, flags: MessageFlags.Ephemeral });
        }
    }
};